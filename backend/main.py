import uvicorn
from fastapi import FastAPI, UploadFile, File, HTTPException, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
import numpy as np
from PIL import Image
import io, os, json, shutil, base64, tempfile
from itertools import zip_longest
from threading import Lock
from ultralytics import YOLO
from dotenv import load_dotenv
from google import genai as google_genai
from google.genai import types as genai_types

load_dotenv()
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
gemini_client = google_genai.Client(api_key=GEMINI_API_KEY) if GEMINI_API_KEY else None

# Load model
model = YOLO("Models/best.pt")

# Warmup
dummy = np.zeros((640, 640, 3), dtype=np.uint8)
model(dummy, verbose=False)
print("Model warmed up ✅")

REPORTS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "reports")
os.makedirs(REPORTS_DIR, exist_ok=True)

_json_write_lock = Lock()

def _write_json_atomic(path: str, data: dict):
    dir_path = os.path.dirname(path)
    with _json_write_lock:
        fd, tmp_path = tempfile.mkstemp(dir=dir_path, suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(data, f, indent=2, ensure_ascii=False)
            os.replace(tmp_path, path)
        except Exception:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
            raise

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/reports-static", StaticFiles(directory=REPORTS_DIR), name="reports-static")

@app.get("/ping")
def ping():
    return {"status": "pong"}

@app.post("/predict")
async def predict(file: UploadFile = File(...)):
    if not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Must be an image")

    image_bytes = await file.read()
    if len(image_bytes) == 0:
        raise HTTPException(status_code=400, detail="Empty file")

    try:
        pil_image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    except Exception:
        raise HTTPException(status_code=400, detail="Could not decode image")

    img_np = np.array(pil_image)
    results = model(img_np)

    detections = []
    for r in results:
        if r.boxes is None:
            continue
        for box in r.boxes:
            cls_id     = int(box.cls[0].item())
            confidence = float(box.conf[0].item())
            x1, y1, x2, y2 = box.xyxy[0].tolist()
            detections.append({
                "class_id":   cls_id,
                "class_name": r.names[cls_id],
                "confidence": round(confidence, 4),
                "box": {
                    "x1": round(x1, 2),
                    "y1": round(y1, 2),
                    "x2": round(x2, 2),
                    "y2": round(y2, 2)
                }
            })

    return {
        "filename":       file.filename,
        "num_detections": len(detections),
        "detections":     detections
    }

class ReportPayload(BaseModel):
    id: int
    name: str
    age: str
    location: str
    bodyRegion: str
    result: str
    classification: str
    confidence: int
    timestamp: str
    notes: str
    predictions: list
    fileNames: list
    imageB64s: list
    annotatedB64s: list = []
    regionMismatchDismissed: bool = False

def _save_b64_image(data_url: str, path: str):
    if not data_url:
        return
    _, _, b64 = data_url.partition(",")
    img_bytes = base64.b64decode(b64 if b64 else data_url)
    with open(path, "wb") as f:
        f.write(img_bytes)

@app.post("/reports")
def save_report(payload: ReportPayload):
    report_dir = os.path.join(REPORTS_DIR, str(payload.id))
    os.makedirs(report_dir, exist_ok=True)

    has_annotated = []
    for i, (img_b64, ann_b64) in enumerate(
        zip_longest(payload.imageB64s, payload.annotatedB64s, fillvalue="")
    ):
        _save_b64_image(img_b64, os.path.join(report_dir, f"image_{i}.jpg"))
        if ann_b64:
            _save_b64_image(ann_b64, os.path.join(report_dir, f"annotated_{i}.jpg"))
            has_annotated.append(True)
        else:
            has_annotated.append(False)

    meta = payload.model_dump()
    del meta["imageB64s"]
    del meta["annotatedB64s"]
    meta["hasAnnotated"] = has_annotated

    _write_json_atomic(os.path.join(report_dir, "data.json"), meta)

    return {"ok": True}

@app.get("/reports")
def list_reports():
    reports = []
    if not os.path.isdir(REPORTS_DIR):
        return reports
    for entry in os.scandir(REPORTS_DIR):
        if not entry.is_dir():
            continue
        data_path = os.path.join(entry.path, "data.json")
        if not os.path.exists(data_path):
            continue
        try:
            with open(data_path, encoding="utf-8") as f:
                raw = f.read()
            try:
                meta = json.loads(raw)
            except json.JSONDecodeError:
                decoder = json.JSONDecoder()
                meta, _ = decoder.raw_decode(raw)
                _write_json_atomic(data_path, meta)
                print(f"[list_reports] Repaired corrupted report {entry.name}")
        except Exception as e:
            print(f"[list_reports] Skipping unrecoverable report {entry.name}: {e}")
            continue
        base_url = f"http://localhost:9123/reports-static/{entry.name}"
        n = len(meta.get("fileNames", []))
        has_ann = meta.get("hasAnnotated", [False] * n)
        meta["images"] = [f"{base_url}/image_{i}.jpg" for i in range(n)]
        meta["image"] = meta["images"][0] if meta["images"] else None
        meta["annotatedImages"] = [
            f"{base_url}/annotated_{i}.jpg" if (i < len(has_ann) and has_ann[i]) else None
            for i in range(n)
        ]
        meta["annotatedImage"] = meta["annotatedImages"][0] if meta["annotatedImages"] else None
        reports.append(meta)
    reports.sort(key=lambda r: r.get("timestamp", ""), reverse=True)
    return reports

@app.patch("/reports/{report_id}/predictions")
def patch_predictions(report_id: int, body: dict):
    data_path = os.path.join(REPORTS_DIR, str(report_id), "data.json")
    if not os.path.exists(data_path):
        raise HTTPException(status_code=404, detail="Report not found")
    with open(data_path, encoding="utf-8") as f:
        meta = json.load(f)
    meta["predictions"] = body.get("predictions", meta.get("predictions", []))
    _write_json_atomic(data_path, meta)
    return {"ok": True}

@app.patch("/reports/{report_id}/annotated-images")
async def patch_annotated_images(report_id: int, body: dict):
    report_dir = os.path.join(REPORTS_DIR, str(report_id))
    data_path = os.path.join(report_dir, "data.json")
    if not os.path.exists(data_path):
        raise HTTPException(status_code=404, detail="Report not found")

    annotated_b64s = body.get("annotatedB64s", [])
    has_annotated = []
    for i, ann_b64 in enumerate(annotated_b64s):
        if ann_b64:
            _save_b64_image(ann_b64, os.path.join(report_dir, f"annotated_{i}.jpg"))
            has_annotated.append(True)
        else:
            has_annotated.append(False)

    with open(data_path, encoding="utf-8") as f:
        meta = json.load(f)
    meta["hasAnnotated"] = has_annotated
    _write_json_atomic(data_path, meta)
    return {"ok": True}

@app.patch("/reports/{report_id}/location")
def patch_report_location(report_id: int, body: dict):
    data_path = os.path.join(REPORTS_DIR, str(report_id), "data.json")
    if not os.path.exists(data_path):
        raise HTTPException(status_code=404, detail="Report not found")
    with open(data_path, encoding="utf-8") as f:
        meta = json.load(f)
    meta["location"] = body.get("location", meta.get("location", ""))
    _write_json_atomic(data_path, meta)
    return {"ok": True}

@app.patch("/reports/{report_id}/dismissed")
def patch_report_dismissed(report_id: int, body: dict):
    data_path = os.path.join(REPORTS_DIR, str(report_id), "data.json")
    if not os.path.exists(data_path):
        raise HTTPException(status_code=404, detail="Report not found")
    with open(data_path, encoding="utf-8") as f:
        meta = json.load(f)
    meta["regionMismatchDismissed"] = body.get("regionMismatchDismissed", True)
    _write_json_atomic(data_path, meta)
    return {"ok": True}

@app.delete("/reports/{report_id}")
def delete_report(report_id: int):
    report_dir = os.path.join(REPORTS_DIR, str(report_id))
    if os.path.isdir(report_dir):
        shutil.rmtree(report_dir)
    return {"ok": True}

GEMINI_PROMPT_FRACTURE = """You are an expert orthopedic radiologist AI assistant.

A primary object detection model (YOLO26s) has analyzed the attached X-ray image and flagged a potential fracture.
I have provided two images:
1. The full radiograph for anatomical context.
2. A cropped image of the specific bounding box where the primary model detected the fracture (Confidence: {confidence}%).
{notes_section}
The referring clinician labelled this scan as: "{body_region}".

Based on these images, complete the following four tasks:

Task 1: Bone Identification
Identify the specific bone(s) located within the cropped bounding box area. Use precise anatomical terminology (e.g., "Distal Radius", "Scaphoid").

Task 2: Detailed Findings
Describe what you, as an AI radiologist, have identified in this image. Include the bone(s) visible, the anatomical region, and whether the identified fracture pattern is consistent with the flagged area. This should read as a clinical summary of what is present in the radiograph.{notes_influence}

Task 3: YOLO Model Reasoning
Explain specifically why the YOLO26s detection model flagged this region as a fracture. Describe the visual features that would cause the model to produce a detection — such as radiolucent lines, cortical discontinuities, step-offs, or abnormal density changes — in 1-2 concise sentences.

Task 4: Body Region Verification
Look at the full radiograph and determine the actual anatomical body region shown. Compare it to the clinician's label ("{body_region}"). If the label is correct or a reasonable match, return it unchanged. If the image clearly shows a different region, return a short plain-English label for the correct region (e.g. "Wrist", "Ankle", "Hip", "Knee", "Shoulder", "Elbow", "Spine", "Hand", "Foot", "Chest", "Pelvis", "Skull"). Only flag a mismatch when you are highly confident the region is wrong.

CRITICAL INSTRUCTION: You must respond ONLY with a valid JSON object. Do not include markdown formatting like ```json or any other text outside the JSON structure.

Use this exact JSON schema:
{{
  "identified_bones": ["Bone Name 1", "Bone Name 2"],
  "detailed_findings": "Your clinical summary of what is identified in the image.",
  "model_reasoning": "Your concise explanation of why the YOLO model flagged this region.",
  "detected_region": "The actual body region visible in this X-ray"
}}"""

GEMINI_PROMPT_NO_FRACTURE = """You are an expert orthopedic radiologist AI assistant.

A primary object detection model (YOLO26s) has analyzed the attached X-ray image and found NO fracture — no bounding boxes were produced above the detection threshold.
I have provided the full radiograph for your review.
{notes_section}
The referring clinician labelled this scan as: "{body_region}".

Based on this image, complete the following four tasks:

Task 1: Bone Identification
Identify the primary bone(s) visible in this radiograph. Use precise anatomical terminology (e.g., "Distal Radius", "Scaphoid").

Task 2: Detailed Findings
Describe what you, as an AI radiologist, have identified in this image. Include the bone(s) visible, the anatomical region, and a description of the bone and soft tissue structures present. This should read as a clinical summary of what is present in the radiograph.{notes_influence}

Task 3: YOLO Model Reasoning
Explain specifically why the YOLO26s detection model did not flag any region as a fracture. Describe the visual features that indicate normal bone integrity — such as smooth cortical margins, continuous bone edges, or uniform trabecular pattern — in 1-2 concise sentences.

Task 4: Body Region Verification
Look at the full radiograph and determine the actual anatomical body region shown. Compare it to the clinician's label ("{body_region}"). If the label is correct or a reasonable match, return it unchanged. If the image clearly shows a different region, return a short plain-English label for the correct region (e.g. "Wrist", "Ankle", "Hip", "Knee", "Shoulder", "Elbow", "Spine", "Hand", "Foot", "Chest", "Pelvis", "Skull"). Only flag a mismatch when you are highly confident the region is wrong.

CRITICAL INSTRUCTION: You must respond ONLY with a valid JSON object. Do not include markdown formatting like ```json or any other text outside the JSON structure.

Use this exact JSON schema:
{{
  "identified_bones": ["Bone Name 1", "Bone Name 2"],
  "detailed_findings": "Your clinical summary of what is identified in the image.",
  "model_reasoning": "Your concise explanation of why the YOLO model did not detect a fracture.",
  "detected_region": "The actual body region visible in this X-ray"
}}"""

@app.post("/gemini-analyze")
async def gemini_analyze(
    file: UploadFile = File(...),
    fracture_detected: str = Form("false"),
    x1: float = Form(0),
    y1: float = Form(0),
    x2: float = Form(0),
    y2: float = Form(0),
    confidence: float = Form(0),
    notes: str = Form(""),
    body_region: str = Form(""),
):
    fracture = fracture_detected.lower() in ("true", "1", "yes")

    if not gemini_client:
        raise HTTPException(status_code=503, detail="Gemini API key not configured")

    image_bytes = await file.read()
    if len(image_bytes) == 0:
        raise HTTPException(status_code=400, detail="Empty file")

    try:
        full_pil = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    except Exception:
        raise HTTPException(status_code=400, detail="Could not decode image")

    notes_section = (
        f"\nClinical Notes from referring clinician: {notes.strip()}\n"
        if notes.strip() else ""
    )
    notes_influence = (
        " Take the clinical notes into account when forming your reasoning, as they may provide context about the mechanism of injury or patient history."
        if notes.strip() else ""
    )

    confidence_pct = round(confidence * 100)

    # Convert images to bytes for the new google.genai SDK
    def pil_to_bytes(img: Image.Image) -> bytes:
        buf = io.BytesIO()
        img.save(buf, format="JPEG")
        return buf.getvalue()

    full_bytes = pil_to_bytes(full_pil)

    if fracture:
        # Clamp crop coordinates within image bounds
        w, h = full_pil.size
        cx1, cy1, cx2, cy2 = (
            max(0, int(x1)), max(0, int(y1)),
            min(w, int(x2)), min(h, int(y2)),
        )
        if cx2 <= cx1 or cy2 <= cy1:
            raise HTTPException(status_code=400, detail="Invalid bounding box coordinates")
        crop_bytes = pil_to_bytes(full_pil.crop((cx1, cy1, cx2, cy2)))
        prompt = GEMINI_PROMPT_FRACTURE.format(
            confidence=confidence_pct,
            notes_section=notes_section,
            notes_influence=notes_influence,
            body_region=body_region or "Not specified",
        )
        contents = [
            prompt,
            genai_types.Part.from_bytes(data=full_bytes, mime_type="image/jpeg"),
            genai_types.Part.from_bytes(data=crop_bytes, mime_type="image/jpeg"),
        ]
    else:
        prompt = GEMINI_PROMPT_NO_FRACTURE.format(
            notes_section=notes_section,
            notes_influence=notes_influence,
            body_region=body_region or "Not specified",
        )
        contents = [
            prompt,
            genai_types.Part.from_bytes(data=full_bytes, mime_type="image/jpeg"),
        ]

    result_text = ""
    try:
        response = gemini_client.models.generate_content(
            model="gemini-2.5-flash",
            contents=contents,
        )
        result_text = response.text.strip()

        # Strip markdown code fences if Gemini wrapped the JSON despite instructions
        if result_text.startswith("```"):
            lines = result_text.splitlines()
            lines = lines[1:]  # drop opening fence
            if lines and lines[-1].strip() == "```":
                lines = lines[:-1]  # drop closing fence
            result_text = "\n".join(lines).strip()

        print(f"[Gemini] response: {result_text[:300]}")
        result_json = json.loads(result_text)
        return result_json
    except json.JSONDecodeError as e:
        print(f"[Gemini] JSON decode error: {e} | raw: {result_text[:300]}")
        raise HTTPException(status_code=502, detail=f"Gemini returned invalid JSON: {str(e)}")
    except Exception as e:
        print(f"[Gemini] API error: {e}")
        raise HTTPException(status_code=502, detail=f"Gemini API error: {str(e)}")


if __name__ == "__main__":
    uvicorn.run(app, host="0.0.0.0", port=9123)