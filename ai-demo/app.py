import os
import time
import spacy
from fastapi import FastAPI

MODEL = os.environ.get("SPACY_MODEL", "en_core_web_sm")
WARMUP_DOCS = int(os.environ.get("WARMUP_DOCS", "2000"))

t0 = time.time()

# Load the NLP model — the startup spike: deserialization + pipeline setup.
nlp = spacy.load(MODEL)

# Warm the inference path by parsing a batch of realistic documents.
_TEMPLATES = [
    "Dell OpenManage Enterprise orchestrates firmware and configuration jobs across thousands of servers.",
    "The platform team tunes CPU requests and limits so cold starts do not throttle readiness probes.",
    "A mutating admission webhook inflates CPU at pod creation and a controller reverts it on Ready.",
    "Customers report slow scale-out when the node is over-committed during a rolling update.",
]
corpus = (_TEMPLATES * (WARMUP_DOCS // len(_TEMPLATES) + 1))[:WARMUP_DOCS]
for _ in nlp.pipe(corpus, batch_size=64):
    pass

boot_ms = (time.time() - t0) * 1000
print(f"boot complete: model={MODEL} warmup_docs={WARMUP_DOCS} total {boot_ms:.0f} ms", flush=True)

app = FastAPI(title="spacy-ai")


@app.get("/healthz")
def healthz():
    return {"status": "ok"}


@app.post("/parse")
def parse(text: str):
    doc = nlp(text)
    return {"tokens": len(doc), "ents": [{"text": e.text, "label": e.label_} for e in doc.ents]}
