"""Build a compact latent-semantic index for client-side query inference."""
import base64, json, re, unicodedata, hashlib
from pathlib import Path
from collections import Counter
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.decomposition import TruncatedSVD
from sklearn.preprocessing import normalize

ROOT=Path(__file__).resolve().parents[1]
STOP=set("a an and are as at be been by for from has have how in into is it its of on or our over that the their these this to using via was were what when where which who will with without we you".split())
def tokens(s):
    s=unicodedata.normalize("NFKD",str(s).lower()).encode("ascii","ignore").decode()
    return [w for w in re.findall(r"[a-z0-9]+",s) if len(w)>1 and w not in STOP]
def corpus_text(p):
    return p["title"]+" "+p["title"]+" "+" ".join(p["topics"])
def encode(a):return base64.b64encode(a.astype(np.int8).tobytes()).decode("ascii")
def main():
    path=ROOT/"dist/data/papers.json"
    raw=path.read_bytes()
    p=json.loads(raw)["papers"]
    vec=TfidfVectorizer(tokenizer=tokens,token_pattern=None,lowercase=False,max_features=2200,min_df=2,sublinear_tf=True)
    X=vec.fit_transform([corpus_text(x) for x in p])
    dim=min(48,X.shape[0]-1,X.shape[1]-1)
    svd=TruncatedSVD(n_components=dim,n_iter=9,random_state=42)
    vectors=normalize(svd.fit_transform(X))
    # A global scale on the projection does not change cosine scores. Int8
    # storage minimizes transfer size and is explicitly evaluated in JS.
    projection=svd.components_.T
    peak=np.abs(projection).max()
    P=np.clip(np.rint(projection*127/peak),-127,127)
    D=np.clip(np.rint(vectors*127),-127,127)
    out={"version":1,"method":"TF-IDF + TruncatedSVD latent semantic analysis (int8)","dimensions":dim,
         "paperIds":[x["id"] for x in p],"corpusSha256":hashlib.sha256(raw).hexdigest(),
         "terms":vec.get_feature_names_out().tolist(),"idf":np.round(vec.idf_,6).tolist(),
         "projection":encode(P),"documents":encode(D),"stopwords":sorted(STOP)}
    dest=ROOT/"dist/data/index.json"
    dest.write_text(json.dumps(out,separators=(",",":")),encoding="utf-8")
    print(f"Built {len(p)} × {dim} LSA index: {len(out['terms'])} terms, {dest.stat().st_size:,} bytes")
if __name__=="__main__":main()
