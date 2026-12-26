"""Collect bibliographic metadata from OpenAlex; no abstracts or PDFs copied."""
import argparse, json, os, time, urllib.parse, urllib.request, urllib.error
from pathlib import Path
from datetime import datetime, timezone

ROOT=Path(__file__).resolve().parents[1]
QUERIES=[
 ("RAG", "retrieval augmented generation"), ("Graph ML", "graph neural networks"),
 ("Federated learning", "federated learning privacy"), ("Computer vision", "object detection computer vision"),
 ("Forecasting", "time series demand forecasting"), ("LLM evaluation", "large language model evaluation"),
 ("Fraud detection", "machine learning financial fraud detection"), ("Databases", "database query optimization"),
 ("Software engineering", "automated software testing"), ("Systems", "resource aware distributed job scheduling"),
 ("Medical imaging", "medical image segmentation"), ("Reinforcement learning", "reinforcement learning planning")
]
FIELDS="id,display_name,publication_year,authorships,primary_location,doi,topics,cited_by_count,open_access,type,is_retracted"
def clean(s,limit=500):
    return " ".join(str(s or "").split())[:limit]
def safe_url(s):
    try:
        u=urllib.parse.urlsplit(s or "")
        return s if u.scheme=="https" and u.hostname and not u.username and not u.password else None
    except ValueError:return None
def normalize(w):
    if w.get("is_retracted") or not w.get("display_name") or not w.get("id") or not w.get("publication_year"):
        return None
    authors=[clean(a.get("author",{}).get("display_name"),120) for a in w.get("authorships",[])]
    authors=[a for a in authors if a]
    loc=w.get("primary_location") or {}
    oa=w.get("open_access") or {}
    topics=[clean(x.get("display_name"),150) for x in w.get("topics",[]) if x.get("display_name")]
    ident=w["id"].rsplit("/",1)[-1]
    return {"id":ident,"title":clean(w["display_name"],400),"authors":authors[:15],"authorCount":len(authors),
            "year":int(w["publication_year"]),"venue":clean((loc.get("source") or {}).get("display_name") or loc.get("raw_source_name"),200),
            "doi":safe_url(w.get("doi")),"url":safe_url(w.get("doi")) or safe_url(loc.get("landing_page_url")) or "https://openalex.org/"+ident,
            "openAccess":bool(oa.get("is_oa")),"oaUrl":safe_url(oa.get("oa_url")) if oa.get("is_oa") else None,
            "citations":max(0,int(w.get("cited_by_count") or 0)),"topics":topics,"type":clean(w.get("type"),40),"groups":[]}
def main():
    p=argparse.ArgumentParser();p.add_argument("--per-query",type=int,default=70);p.add_argument("--output",type=Path,default=ROOT/"dist/data/papers.json");a=p.parse_args()
    if not 5<=a.per_query<=100:p.error("per-query must be 5–100")
    records={};requests=[]
    for group,query in QUERIES:
        params={"search":query,"per_page":a.per_query,"select":FIELDS,"filter":"is_retracted:false,type:article|preprint"}
        key=os.environ.get("OPENALEX_API_KEY")
        if key:params["api_key"]=key
        u="https://api.openalex.org/works?"+urllib.parse.urlencode(params)
        for retry in range(3):
            try:
                req=urllib.request.Request(u,headers={"User-Agent":"ResearchLens academic portfolio metadata index/1.0"})
                with urllib.request.urlopen(req,timeout=35) as r:d=json.load(r)
                break
            except (urllib.error.URLError,TimeoutError) as e:
                if retry==2:raise RuntimeError(f"Metadata request failed for {group}: {type(e).__name__}") from e
                time.sleep(2**retry)
        found=0
        for w in d["results"]:
            row=normalize(w)
            if not row:continue
            if row["id"] in records:
                stored=records[row["id"]]
                if group not in stored["groups"]:stored["groups"].append(group)
            else:
                row["groups"].append(group);records[row["id"]]=row
            found+=1
        requests.append({"group":group,"query":query,"received":found})
        print(group,found,"unique so far",len(records),flush=True)
        time.sleep(.7)
    # Deduplicate DOIs as well as OpenAlex IDs.
    unique={};seen=set()
    for ident,row in records.items():
        doi=(row["doi"] or "").lower()
        if doi and doi in seen:continue
        if doi:seen.add(doi)
        unique[ident]=row
    output={"source":"OpenAlex","sourceUrl":"https://openalex.org","metadataOnly":True,"collectedAt":datetime.now(timezone.utc).isoformat(),
            "scope":"A bounded computer science and AI discovery index, not every published paper.","queries":requests,
            "papers":sorted(unique.values(),key=lambda x:x["id"])}
    a.output.parent.mkdir(parents=True,exist_ok=True)
    a.output.write_text(json.dumps(output,ensure_ascii=False,separators=(",",":")),encoding="utf-8")
    print("Saved",len(unique),"unique papers",flush=True)
if __name__=="__main__":main()
