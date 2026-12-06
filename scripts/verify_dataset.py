#!/usr/bin/env python3
"""
Independent verification of PharmDB's published dataset against FDA's originals.

This script deliberately shares NO code with the TypeScript ingestion pipeline
(scripts/update-data.ts, src/data/*) or the app's analytics (src/lib/*). It is
written in a different language, uses only the Python standard library, and
re-implements from scratch:

  * reading the FDA Orange Book ZIP (products.txt, patent.txt, exclusivity.txt);
  * decoding PharmDB's dictionary-encoded public/data/orangebook.json;
  * parsing FDA's patent use code and exclusivity code HTML tables;
  * every count in meta.json and every figure on the Analytics page.

It then reconciles the published records with FDA's rows one-for-one, as
multisets, after applying ONLY the documented transformations:

  * leading/trailing whitespace trimmed from every field;
  * "Mmm d, yyyy" dates -> ISO "yyyy-mm-dd"; "Approved Prior to Jan 1, 1982" -> null;
  * Yes/No and Y/blank flags -> true/false;
  * the "DF;Route" column split at the semicolon into dosage form and route.

Usage:
  python3 -I scripts/verify_dataset.py --zip FILE [--data public/data]
  python3 -I scripts/verify_dataset.py --download          # fetch FDA's current ZIP
  options: --codes {fetch,skip}  --today YYYY-MM-DD  --report FILE  --stats-json FILE
           --allow-newer-source  (ZIP newer than the published data: warn, skip reconciliation)
           --check-latest        (also check that FDA's landing page links to the published file)

Two different questions are answered separately:
  * "does the published data equal this FDA file?" (--zip / --download), and
  * "is this FDA file the latest release FDA links to right now?" (--check-latest).
The second is recorded with the time it was checked; it can become false later.

Exit status: 0 = all checks passed, 1 = at least one check failed,
2 = usage error or the FDA source could not be read.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import html
import html.parser
import io
import json
import os
import re
import sys
import urllib.request
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

FDA_PAGE = "https://www.fda.gov/drugs/drug-approvals-and-databases/orange-book-data-files"
FDA_HOST = "https://www.fda.gov"
USE_CODES_URL = "https://www.accessdata.fda.gov/scripts/cder/ob/results_patent.cfm"
EXCL_CODES_URL = "https://www.accessdata.fda.gov/scripts/cder/ob/results_exclusivity.cfm"
# FDA's accessdata host rejects User-Agents that contain a URL.
UA = "Mozilla/5.0 (compatible; PharmDB-independent-verifier)"

PRODUCT_COLS = ["Ingredient", "DF;Route", "Trade_Name", "Applicant", "Strength", "Appl_Type", "Appl_No",
                "Product_No", "TE_Code", "Approval_Date", "RLD", "RS", "Type", "Applicant_Full_Name"]
PATENT_COLS = ["Appl_Type", "Appl_No", "Product_No", "Patent_No", "Patent_Expire_Date_Text",
               "Drug_Substance_Flag", "Drug_Product_Flag", "Patent_Use_Code", "Delist_Flag", "Submission_Date"]
EXCL_COLS = ["Appl_Type", "Appl_No", "Product_No", "Exclusivity_Code", "Exclusivity_Date"]

# Published JSON field names, in the order used for the comparison tuples.
PRODUCT_FIELDS = ["ingredient", "dosageForm", "route", "tradeName", "applicant", "strength", "applType", "applNo",
                  "productNo", "teCode", "approvalDate", "rld", "rs", "status", "applicantFullName"]
PATENT_FIELDS = ["applType", "applNo", "productNo", "patentNo", "expireDate", "drugSubstance", "drugProduct",
                 "useCode", "delistRequested", "submissionDate"]
EXCL_FIELDS = ["applType", "applNo", "productNo", "code", "expireDate"]

PRE_1982 = "Approved Prior to Jan 1, 1982"


# --------------------------------------------------------------------------- results

class Results:
    def __init__(self) -> None:
        self.checks: list[dict] = []
        # Structured facts for the published report (shown on the Methodology page).
        self.facts: dict = {}

    def add(self, name: str, ok: bool | None, detail: str = "") -> None:
        status = "PASS" if ok is True else "FAIL" if ok is False else "NOT VERIFIED"
        self.checks.append({"check": name, "status": status, "detail": detail})
        print(f"[{status:12}] {name}" + (f" - {detail}" if detail else ""))

    def warn(self, name: str, detail: str) -> None:
        self.checks.append({"check": name, "status": "WARNING", "detail": detail})
        print(f"[WARNING     ] {name} - {detail}")

    @property
    def failed(self) -> bool:
        return any(c["status"] == "FAIL" for c in self.checks)


# --------------------------------------------------------------------------- network

def http_get(url: str, timeout: int = 120) -> tuple[bytes, dict]:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 (fixed https URLs)
        return resp.read(), {k.lower(): v for k, v in resp.headers.items()}


def discover_zip_url() -> str:
    """Finds the ZIP link on FDA's landing page instead of trusting a hard-coded URL."""
    page, _ = http_get(FDA_PAGE)
    text = page.decode("utf-8", "replace")
    m = re.search(r'href="(/media/\d+/download[^"]*)"[^>]*>[^<]*(?:compressed|\.ZIP)', text, re.I)
    if not m:
        raise RuntimeError("could not find the Orange Book ZIP link on FDA's data files page")
    return FDA_HOST + html.unescape(m.group(1))


# --------------------------------------------------------------------------- FDA files

def iso_date(text: str) -> str:
    return dt.datetime.strptime(text, "%b %d, %Y").date().isoformat()


def read_fda_table(raw: bytes, expected_cols: list[str], name: str) -> tuple[list[list[str]], int]:
    """Returns (rows of untrimmed fields, number of fields that had surrounding whitespace)."""
    text = raw.decode("ascii")  # FDA documents the files as ASCII; anything else is a failure.
    lines = text.split("\r\n") if "\r\n" in text else text.split("\n")
    while lines and lines[-1] == "":
        lines.pop()
    header = lines[0].split("~")
    if header != expected_cols:
        raise ValueError(f"{name}: unexpected header {header}")
    rows, padded = [], 0
    for n, line in enumerate(lines[1:], start=2):
        fields = line.split("~")
        if len(fields) != len(expected_cols):
            raise ValueError(f"{name} line {n}: {len(fields)} fields")
        padded += sum(1 for f in fields if f != f.strip())
        rows.append(fields)
    return rows, padded


def yes_no(v: str) -> bool:
    if v not in ("Yes", "No"):
        raise ValueError(f"unexpected Yes/No value {v!r}")
    return v == "Yes"


def y_blank(v: str) -> bool:
    if v not in ("Y", ""):
        raise ValueError(f"unexpected Y/blank value {v!r}")
    return v == "Y"


def expected_product(f: list[str]) -> tuple:
    f = [x.strip() for x in f]
    form, _, route = f[1].partition(";")
    approval = None if f[9] == PRE_1982 else iso_date(f[9])
    return (f[0], form.strip(), route.strip(), f[2], f[3], f[4], f[5], f[6], f[7], f[8], approval,
            yes_no(f[10]), yes_no(f[11]), f[12], f[13])


def expected_patent(f: list[str]) -> tuple:
    f = [x.strip() for x in f]
    return (f[0], f[1], f[2], f[3], iso_date(f[4]), y_blank(f[5]), y_blank(f[6]), f[7], y_blank(f[8]),
            iso_date(f[9]) if f[9] else None)


def expected_excl(f: list[str]) -> tuple:
    f = [x.strip() for x in f]
    return (f[0], f[1], f[2], f[3], iso_date(f[4]))


# --------------------------------------------------------------------------- published data

def decode_table(table: dict, fields: list[str], name: str) -> list[tuple]:
    cols = table["columns"]
    if sorted(cols) != sorted(fields):
        raise ValueError(f"{name}: published columns {sorted(cols)} differ from expected {sorted(fields)}")
    n = table["length"]
    out_cols = []
    for f in fields:
        d, idx = cols[f]["d"], cols[f]["i"]
        if len(idx) != n:
            raise ValueError(f"{name}.{f}: {len(idx)} indices for {n} rows")
        if any(not isinstance(i, int) or i < 0 or i >= len(d) for i in idx):
            raise ValueError(f"{name}.{f}: index out of range")
        out_cols.append([d[i] for i in idx])
    return list(zip(*out_cols)) if n else []


# --------------------------------------------------------------------------- FDA code lists

class TableParser(html.parser.HTMLParser):
    """Collects the text of every <td> cell, row by row."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.rows: list[list[str]] = []
        self._row: list[str] | None = None
        self._cell: list[str] | None = None

    def handle_starttag(self, tag, attrs):
        if tag == "tr":
            self._row = []
        elif tag in ("td", "th") and self._row is not None:
            self._cell = []

    def handle_endtag(self, tag):
        if tag in ("td", "th") and self._cell is not None and self._row is not None:
            self._row.append(" ".join("".join(self._cell).split()))
            self._cell = None
        elif tag == "tr" and self._row is not None:
            self.rows.append(self._row)
            self._row = None

    def handle_data(self, data):
        if self._cell is not None:
            self._cell.append(data)


def parse_code_page(raw: bytes) -> dict[str, str]:
    p = TableParser()
    p.feed(raw.decode("utf-8", "replace"))
    out = {}
    for row in p.rows:
        if len(row) >= 2 and row[0] and row[0].lower() != "code":
            out[row[0]] = row[1]
    return out


# --------------------------------------------------------------------------- statistics

def base_excl(code: str) -> str:
    return re.sub(r"-\d+$", "", code)


def compute_stats(products: list[dict], patents: list[dict], excls: list[dict], today: str) -> dict:
    """Recomputes every figure on the Analytics page from first principles."""
    apps: dict[str, dict] = {}
    for p in products:
        a = apps.setdefault(p["applType"] + p["applNo"], {"type": p["applType"], "products": [], "patents": [], "excl": []})
        a["products"].append(p)
    for r in patents:
        apps[r["applType"] + r["applNo"]]["patents"].append(r)
    for e in excls:
        apps[e["applType"] + e["applNo"]]["excl"].append(e)

    status = Counter(p["status"] for p in products)

    approvals: dict[int, list[int]] = defaultdict(lambda: [0, 0])
    for a in apps.values():
        dates = [p["approvalDate"] for p in a["products"]]
        if any(d is None for d in dates):
            continue
        year = int(min(dates)[:4])
        if year >= 1985:
            approvals[year][0 if a["type"] == "N" else 1] += 1

    latest_by_patent: dict[str, str] = {}
    for r in patents:
        if r["patentNo"].endswith("*PED"):
            continue
        if r["expireDate"] > latest_by_patent.get(r["patentNo"], ""):
            latest_by_patent[r["patentNo"]] = r["expireDate"]
    year0 = int(today[:4])
    expiries = Counter(int(d[:4]) for d in latest_by_patent.values() if d >= today)
    expiries_by_year = [[y, expiries.get(y, 0)] for y in range(year0, year0 + 15)]

    active_excl: Counter = Counter()
    for key, a in apps.items():
        for code in {e["code"] for e in a["excl"] if e["expireDate"] >= today}:
            active_excl[base_excl(code)] += 1

    def holder(a: dict) -> str:
        # Most frequent full name among the application's products; ties -> lowest product number.
        names = [p["applicantFullName"] for p in sorted(a["products"], key=lambda p: p["productNo"])]
        c = Counter(names)
        top = max(c.values())
        return next(n for n in names if c[n] == top)

    holders = {"N": Counter(), "A": Counter()}
    for a in apps.values():
        if any(p["status"] != "DISCN" for p in a["products"]):
            holders[a["type"]][holder(a)] += 1

    routes = Counter(p["route"] for p in products if p["status"] != "DISCN")

    nda_patent = nda_excl = 0
    unexpired_patents = set()
    for a in apps.values():
        if a["type"] != "N":
            continue
        pat = [r["expireDate"] for r in a["patents"] if not r["patentNo"].endswith("*PED")]
        exc = [e["expireDate"] for e in a["excl"]] + [r["expireDate"] for r in a["patents"] if r["patentNo"].endswith("*PED")]
        nda_patent += bool(pat) and max(pat) >= today
        nda_excl += bool(exc) and max(exc) >= today
        unexpired_patents |= {r["patentNo"] for r in a["patents"] if not r["patentNo"].endswith("*PED") and r["expireDate"] >= today}

    return {
        "today": today,
        "productsByStatus": {k: status.get(k, 0) for k in ("RX", "OTC", "DISCN")},
        "approvalsByYear": [[y, v[0], v[1]] for y, v in sorted(approvals.items())],
        "patentExpiriesByYear": expiries_by_year,
        "activeExclusivityByType": sorted(active_excl.items(), key=lambda kv: (-kv[1], kv[0])),
        "ndaHolders": sorted(holders["N"].items(), key=lambda kv: (-kv[1], kv[0])),
        "andaHolders": sorted(holders["A"].items(), key=lambda kv: (-kv[1], kv[0])),
        "marketedProductsByRoute": sorted(routes.items(), key=lambda kv: (-kv[1], kv[0])),
        "ndaWithUnexpiredPatent": nda_patent,
        "ndaWithUnexpiredExclusivity": nda_excl,
        "unexpiredPatents": len(unexpired_patents),
    }


# --------------------------------------------------------------------------- main

def multiset_diff(expected: list[tuple], actual: list[tuple]) -> tuple[Counter, Counter]:
    e, a = Counter(expected), Counter(actual)
    return e - a, a - e


def add_months(iso: str, months: int) -> str:
    d = dt.date.fromisoformat(iso)
    y, m = divmod(d.month - 1 + months, 12)
    y += d.year
    m += 1
    for day in (d.day, 30, 29, 28):
        try:
            return dt.date(y, m, day).isoformat()
        except ValueError:
            continue
    raise ValueError(iso)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    src = ap.add_mutually_exclusive_group()
    src.add_argument("--zip", help="FDA Orange Book ZIP to reconcile against")
    src.add_argument("--download", action="store_true", help="download FDA's current ZIP")
    ap.add_argument("--data", default="public/data", help="published data directory")
    ap.add_argument("--codes", choices=["fetch", "skip"], default="fetch", help="verify code definitions against FDA")
    ap.add_argument("--today", default=dt.datetime.now(dt.timezone.utc).date().isoformat())
    ap.add_argument("--report", help="write a JSON report of every check")
    ap.add_argument("--stats-json", help="write the independently computed dashboard figures as JSON")
    ap.add_argument("--allow-newer-source", action="store_true",
                    help="if FDA's ZIP is newer than the published data, warn instead of failing")
    ap.add_argument("--check-latest", action="store_true",
                    help="check that the ZIP linked from FDA's landing page is the published file")
    args = ap.parse_args()

    res = Results()
    data_dir = Path(args.data)
    try:
        meta = json.loads((data_dir / "meta.json").read_text())
        encoded = json.loads((data_dir / "orangebook.json").read_text())
        codes = json.loads((data_dir / "codes.json").read_text())
    except (OSError, ValueError) as err:
        print(f"cannot read published data: {err}", file=sys.stderr)
        return 1

    # ---- decode the published dataset (independent decoder)
    try:
        pub_products = decode_table(encoded["products"], PRODUCT_FIELDS, "products")
        pub_patents = decode_table(encoded["patents"], PATENT_FIELDS, "patents")
        pub_excl = decode_table(encoded["exclusivities"], EXCL_FIELDS, "exclusivities")
        res.add("published orangebook.json decodes", True,
                f"{len(pub_products)} products, {len(pub_patents)} patent rows, {len(pub_excl)} exclusivity rows")
    except (KeyError, ValueError, TypeError) as err:
        res.add("published orangebook.json decodes", False, str(err))
        return finish(res, args)
    res.add("schema version matches meta.json", encoded.get("schemaVersion") == meta.get("schemaVersion"),
            f"orangebook.json {encoded.get('schemaVersion')}, meta.json {meta.get('schemaVersion')}")

    products = [dict(zip(PRODUCT_FIELDS, r)) for r in pub_products]
    patents = [dict(zip(PATENT_FIELDS, r)) for r in pub_patents]
    excls = [dict(zip(EXCL_FIELDS, r)) for r in pub_excl]

    # ---- obtain the FDA source
    zip_bytes = None
    landing = None  # (url, bytes, headers) of the ZIP FDA's landing page links to, if downloaded
    if args.zip:
        zip_bytes = Path(args.zip).read_bytes()
        source_label = args.zip
    elif args.download:
        try:
            url = discover_zip_url()
            zip_bytes, headers = http_get(url)
            landing = (url, zip_bytes, headers)
            source_label = f"{url} ({headers.get('content-disposition', 'no file name')}, Last-Modified {headers.get('last-modified')})"
        except Exception as err:  # noqa: BLE001
            print(f"could not download the FDA ZIP: {err}", file=sys.stderr)
            return 2
    if zip_bytes is not None:
        print(f"FDA source: {source_label}")
        sha = hashlib.sha256(zip_bytes).hexdigest()
        print(f"FDA ZIP sha256 {sha}, {len(zip_bytes)} bytes")
        same = sha == meta["source"]["sha256"] and len(zip_bytes) == meta["source"]["bytes"]
        if not same and args.allow_newer_source:
            res.warn("FDA ZIP matches the published dataset",
                     f"FDA now serves sha256 {sha[:12]}…, published data is {meta['source']['sha256'][:12]}…; "
                     "row reconciliation skipped (the weekly update will pick up the new file)")
            zip_bytes = None
        else:
            res.add("FDA ZIP checksum and size match meta.json", same, f"sha256 {sha[:12]}…")

    if args.check_latest:
        check_latest_release(res, meta, landing)

    stats_today = args.today
    if zip_bytes is not None:
        try:
            zf = zipfile.ZipFile(io.BytesIO(zip_bytes))
            bad = zf.testzip()
            if bad:
                raise ValueError(f"corrupt member {bad}")
            members = {Path(n).name.lower(): n for n in zf.namelist()}
            raw = {k: zf.read(members[k]) for k in ("products.txt", "patent.txt", "exclusivity.txt")}
            prod_rows, prod_pad = read_fda_table(raw["products.txt"], PRODUCT_COLS, "products.txt")
            pat_rows, pat_pad = read_fda_table(raw["patent.txt"], PATENT_COLS, "patent.txt")
            exc_rows, exc_pad = read_fda_table(raw["exclusivity.txt"], EXCL_COLS, "exclusivity.txt")
            exp_products = [expected_product(r) for r in prod_rows]
            exp_patents = [expected_patent(r) for r in pat_rows]
            exp_excl = [expected_excl(r) for r in exc_rows]
        except (KeyError, ValueError, zipfile.BadZipFile, UnicodeDecodeError) as err:
            res.add("FDA ZIP readable with documented layout", False, str(err))
            return finish(res, args)
        res.facts["source"] = {"fileName": meta["source"].get("fileName"), "sha256": meta["source"]["sha256"], "matchesPublished": True}
        res.facts["whitespaceTrimmed"] = {"products": prod_pad, "patents": pat_pad, "exclusivities": exc_pad}
        res.add("FDA ZIP readable with documented layout", True,
                f"{len(prod_rows)} product rows, {len(pat_rows)} patent rows, {len(exc_rows)} exclusivity rows "
                f"(fields with surrounding whitespace trimmed: products {prod_pad}, patents {pat_pad}, exclusivity {exc_pad})")

        for label, exp, act in (("products", exp_products, pub_products),
                                ("patent rows", exp_patents, pub_patents),
                                ("exclusivity rows", exp_excl, pub_excl)):
            missing, extra = multiset_diff(exp, act)
            detail = f"FDA {len(exp)}, published {len(act)}, missing {sum(missing.values())}, not in FDA source {sum(extra.values())}"
            if missing:
                detail += f"; e.g. missing {next(iter(missing))}"
            if extra:
                detail += f"; e.g. unexpected {next(iter(extra))}"
            res.add(f"{label}: every published record equals an FDA record (and vice versa)", not missing and not extra, detail)
            res.facts.setdefault("reconciliation", {})[label] = {
                "fda": len(exp), "published": len(act), "matched": len(act) - sum(extra.values()),
                "missing": sum(missing.values()), "unexpected": sum(extra.values())}

        # Duplicates in FDA's own files are reported (they must be carried through unchanged, which the multiset check proves).
        prod_keys = Counter((r[6], r[7], r[8]) for r in exp_products)
        dup_prod = [k for k, n in prod_keys.items() if n > 1]
        res.add("product keys (type + application + product no.) unique in FDA source and published data",
                not dup_prod, f"{len(dup_prod)} duplicate keys")
        dup_pat = sum(n - 1 for n in Counter(exp_patents).values() if n > 1)
        dup_exc = sum(n - 1 for n in Counter(exp_excl).values() if n > 1)
        res.facts["fdaDuplicateRows"] = {"patents": dup_pat, "exclusivities": dup_exc}
        if dup_pat or dup_exc:
            res.warn("exact duplicate rows in FDA source (carried through unchanged)",
                     f"patent {dup_pat}, exclusivity {dup_exc}")
    else:
        res.add("record-level reconciliation against FDA ZIP", None, "no FDA ZIP supplied (use --zip or --download)")

    # ---- referential integrity and identifiers (published data)
    pkeys = {(p["applType"], p["applNo"], p["productNo"]) for p in products}
    orphans_p = [r for r in patents if (r["applType"], r["applNo"], r["productNo"]) not in pkeys]
    orphans_e = [r for r in excls if (r["applType"], r["applNo"], r["productNo"]) not in pkeys]
    res.add("every patent and exclusivity row links to a listed product", not orphans_p and not orphans_e,
            f"{len(orphans_p)} patent and {len(orphans_e)} exclusivity rows without a product")
    bad_ids = [p for p in products if p["applType"] not in ("N", "A") or not re.fullmatch(r"\d{6}", p["applNo"])
               or not re.fullmatch(r"\d{3}", p["productNo"])]
    res.add("application identifiers well-formed (N/A, 6-digit application, 3-digit product)", not bad_ids,
            f"{len(bad_ids)} malformed")
    anda_patents = [r for r in patents if r["applType"] != "N"]
    res.add("patents listed only for NDAs", not anda_patents, f"{len(anda_patents)} patent rows on ANDAs")
    bad_pat = [r["patentNo"] for r in patents if not re.fullmatch(r"(\d{7,8}|RE\d{5})(\*PED)?", r["patentNo"])]
    res.add("patent numbers well-formed", not bad_pat, f"{len(bad_pat)} unusual, e.g. {bad_pat[:3]}")

    # Pediatric exclusivity rows: each *PED row should sit on a listed patent for the same product
    # and expire six months after it. This checks FDA's data (reported, never altered).
    base_dates = defaultdict(set)
    for r in patents:
        if not r["patentNo"].endswith("*PED"):
            base_dates[(r["applType"], r["applNo"], r["productNo"], r["patentNo"])].add(r["expireDate"])
    ped = [r for r in patents if r["patentNo"].endswith("*PED")]
    ped_no_base = [r for r in ped if not base_dates.get((r["applType"], r["applNo"], r["productNo"], r["patentNo"][:-4]))]
    ped_not_6m = [r for r in ped if r not in ped_no_base and
                  r["expireDate"] not in {add_months(d, 6) for d in base_dates[(r["applType"], r["applNo"], r["productNo"], r["patentNo"][:-4])]}]
    res.facts["pediatric"] = {"pedRows": len(ped), "withoutBasePatent": len(ped_no_base), "notBasePlusSixMonths": len(ped_not_6m)}
    res.add("*PED rows reconciled (pediatric exclusivity attached to listed patents)", True,
            f"{len(ped)} *PED rows; {len(ped_no_base)} without the base patent listed on the same product; "
            f"{len(ped_not_6m)} whose date is not exactly base + 6 months (FDA data, reported only)")

    # ---- meta.json counts recomputed independently
    apps = {(p["applType"], p["applNo"]) for p in products}
    recount = {
        "products": len(products),
        "applications": len(apps),
        "ndaApplications": sum(1 for t, _ in apps if t == "N"),
        "andaApplications": sum(1 for t, _ in apps if t == "A"),
        "patentRows": len(patents),
        "distinctPatents": len({r["patentNo"].removesuffix("*PED") for r in patents}),
        "exclusivityRows": len(excls),
        "ingredients": len({p["ingredient"] for p in products}),
    }
    diffs = {k: (meta["counts"].get(k), v) for k, v in recount.items() if meta["counts"].get(k) != v}
    res.add("meta.json counts equal independent recount", not diffs,
            ", ".join(f"{k}={v}" for k, v in recount.items()) if not diffs else f"differences (meta, recount): {diffs}")
    latest_appr = max((p["approvalDate"] for p in products if p["approvalDate"]), default=None)
    latest_sub = max((r["submissionDate"] for r in patents if r["submissionDate"]), default=None)
    res.add("meta.json latest approval / patent submission dates",
            meta.get("latestApprovalDate") == latest_appr and meta.get("latestPatentSubmissionDate") == latest_sub,
            f"{latest_appr} / {latest_sub}")

    # ---- TE codes present
    te = Counter(c.strip() for p in products for c in p["teCode"].split(",") if c.strip())
    te_bad = [c for c in te if not re.fullmatch(r"[AB][A-Z]\d*", c)]
    res.add("therapeutic equivalence codes well-formed", not te_bad,
            f"{len(te)} distinct codes, base codes {sorted({c[:2] for c in te})}")

    # ---- code definitions
    used_use = {r["useCode"] for r in patents if r["useCode"]}
    used_exc = {e["code"] for e in excls}
    pub_use, pub_exc = codes.get("patentUseCodes", {}), codes.get("exclusivityCodes", {})
    unused = sorted(set(pub_use) - used_use)
    res.add("codes.json lists only patent use codes referenced by the data", not unused, f"{len(unused)} unreferenced")
    if args.codes == "fetch":
        res.facts["codeDefinitionsCheck"] = {"checkedAt": now_iso(), "verified": False}
        try:
            fda_use = parse_code_page(http_get(USE_CODES_URL)[0])
            fda_exc = parse_code_page(http_get(EXCL_CODES_URL)[0])
            if len(fda_use) < 1000 or len(fda_exc) < 20:
                raise ValueError(f"FDA code tables look incomplete ({len(fda_use)} / {len(fda_exc)})")
        except Exception as err:  # noqa: BLE001
            res.add("code definitions match FDA's published lists", None, f"FDA code lists unavailable: {err}")
        else:
            res.facts["codeDefinitionsCheck"]["verified"] = True
            norm = lambda s: " ".join(s.split())  # noqa: E731
            for label, pub, fda, used in (("patent use code", pub_use, fda_use, used_use),
                                          ("exclusivity code", pub_exc, fda_exc, used_exc)):
                wrong = [c for c in pub if c in fda and norm(pub[c]) != norm(fda[c])]
                invented = [c for c in pub if c not in fda]
                missing = sorted(c for c in used if c in fda and c not in pub)
                undefined = sorted(c for c in used if c not in fda)
                res.facts.setdefault("codeDefinitions", {})[label] = {
                    "published": len(pub), "fdaList": len(fda), "differing": len(wrong), "notOnFdaList": len(invented),
                    "omitted": len(missing), "usedWithoutFdaDefinition": len(undefined)}
                res.add(f"{label} definitions identical to FDA's list", not wrong and not invented and not missing,
                        f"{len(pub)} published, FDA lists {len(fda)}; differing {len(wrong)}{' e.g. ' + wrong[0] if wrong else ''}, "
                        f"not on FDA list {len(invented)}{' e.g. ' + invented[0] if invented else ''}, "
                        f"used but omitted {len(missing)}{' e.g. ' + missing[0] if missing else ''}")
                if undefined:
                    res.warn(f"{label}s used in the data with no FDA definition",
                             f"{len(undefined)} (shown as 'Definition not published'): {', '.join(undefined[:10])}")
    else:
        res.add("code definitions match FDA's published lists", None, "skipped (--codes skip)")

    # ---- dashboard figures
    stats = compute_stats(products, patents, excls, stats_today)
    res.add("dashboard figures recomputed", True,
            f"as of {stats_today}: unexpired patents {stats['unexpiredPatents']}, NDAs with unexpired patent "
            f"{stats['ndaWithUnexpiredPatent']}, NDAs with unexpired exclusivity {stats['ndaWithUnexpiredExclusivity']}")
    if args.stats_json:
        Path(args.stats_json).write_text(json.dumps(stats, indent=1))

    res.facts["datasetProcessedAt"] = meta.get("processedAt")
    return finish(res, args)


def now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def check_latest_release(res: Results, meta: dict, landing: tuple | None) -> None:
    """Is the published file the one FDA's landing page links to right now? Recorded with its time."""
    name = "published dataset is the file FDA's Orange Book data page links to now"
    fact = {"checkedAt": now_iso(), "pageUrl": FDA_PAGE, "fileName": None, "sha256": None, "matchesPublished": None}
    res.facts["latestRelease"] = fact
    try:
        if landing:
            url, data, headers = landing
        else:
            url = discover_zip_url()
            data, headers = http_get(url)
    except Exception as err:  # noqa: BLE001
        res.add(name, None, f"FDA's page or file could not be reached: {err}")
        return
    m = re.search(r'filename="?([^";]+)"?', headers.get("content-disposition", ""))
    sha = hashlib.sha256(data).hexdigest()
    fact.update(fileName=m.group(1) if m else None, sha256=sha, matchesPublished=sha == meta["source"]["sha256"])
    res.add(name, fact["matchesPublished"],
            f"FDA links {fact['fileName'] or url} (sha256 {sha[:12]}…, Last-Modified {headers.get('last-modified')}); "
            f"published {meta['source'].get('fileName')} (sha256 {meta['source']['sha256'][:12]}…)")


def where_run() -> dict:
    """Records honestly where the verification ran."""
    if os.environ.get("GITHUB_ACTIONS") == "true":
        server, repo, run = (os.environ.get(k, "") for k in ("GITHUB_SERVER_URL", "GITHUB_REPOSITORY", "GITHUB_RUN_ID"))
        return {"kind": "github-actions", "workflow": os.environ.get("GITHUB_WORKFLOW", ""),
                "url": f"{server}/{repo}/actions/runs/{run}" if server and repo and run else None}
    return {"kind": "local", "url": None}


def finish(res: Results, args) -> int:
    summary = Counter(c["status"] for c in res.checks)
    print("\nSummary: " + ", ".join(f"{k} {v}" for k, v in sorted(summary.items())))
    if args.report:
        report = {
            "verifier": "scripts/verify_dataset.py",
            "verifiedAt": now_iso(),
            "ranIn": where_run(),
            "result": "FAIL" if res.failed else "PASS",
            "summary": {k: summary.get(k, 0) for k in ("PASS", "FAIL", "WARNING", "NOT VERIFIED")},
            **res.facts,
            "checks": res.checks,
        }
        Path(args.report).write_text(json.dumps(report, indent=1) + "\n")
    return 1 if res.failed else 0


if __name__ == "__main__":
    sys.exit(main())
