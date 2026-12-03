# FractureScan AI

**Find bone fractures in X-rays, draw a box around each one, and write it up as a report.**

[**Project page & demo video →**](https://laithabuhannun.github.io/fracturescan-ai/)

![FractureScan AI report view](docs/media/report.jpg)

Hairline fractures are easy to miss, especially on a busy shift. FractureScan AI is a decision-support tool: a clinician uploads an X-ray, a YOLO26 object detector finds and boxes likely fractures, and an LLM (Google Gemini) writes a short radiology-style summary next to it. Every scan is saved to a patient library and can be exported as a PDF.

> Built for UTS *Computer Science Studio 2* (2026) as a team of six. It is a research prototype, not a medical device. Every result must be checked by a qualified clinician.

---

## How it works

1. **Upload.** Drop in one or more X-rays and add the patient's name, age and body region.
2. **Detect.** The FastAPI backend runs each image through a YOLO26s model trained on FracAtlas. Each fracture gets a bounding box and a confidence score.
3. **Explain.** Gemini 2.5 Flash looks at the same image and the detections, then writes the findings and the model's reasoning. If no API key is set, the app falls back to a template summary.
4. **Report.** Results are saved under `reports/`, show up in the patient library, and can be downloaded as an annotated image or a PDF.

```
React (Vite)  ──►  FastAPI  ──►  YOLO26s (Ultralytics)  ──►  boxes + confidence
                       └──────►  Gemini 2.5 Flash       ──►  findings + reasoning
```

## The model

All experiments use **FracAtlas**: 4,083 X-rays (717 fractured, 3,366 not), split 80/10/10. That's about a 4.7 : 1 imbalance, which was the main problem to solve.

We changed one thing at a time across four YOLO26 setups:

| Model | Setup | Precision | Recall | mAP@0.5 | mAP@0.5:0.95 |
|---|---|---|---|---|---|
| 1 | YOLO26n, no augmentation (baseline) | 0.516 | 0.386 | 0.398 | 0.161 |
| 2 | YOLO26n + built-in augmentation | 0.472 | 0.325 | 0.263 | 0.122 |
| 3 | YOLO26s + built-in augmentation | 0.543 | 0.349 | 0.340 | 0.143 |
| **4** | **YOLO26s + manual augmentation to balance classes** | **0.586** | **0.486** | **0.421** | **0.177** |

**What we learned:** a bigger model on its own barely helped, and YOLO's built-in augmentation actually hurt on this imbalanced data. Balancing the classes (growing the fractured set from 717 to 3,584 images with X-ray-safe augmentations) raised recall by about 26%. Recall matters most here, because a missed fracture is worse than a false alarm.

Model 4 is the one in `backend/Models/best.pt`.

## Run it locally

You need Python 3.10+ and Node 18+.

```bash
# backend
cd backend
pip install -r requirements.txt
echo "GEMINI_API_KEY=your_key_here" > .env    # optional, for the AI summary
uvicorn main:app --port 9123

# frontend (new terminal)
cd frontend
npm install
echo "VITE_API_URL=http://localhost:9123" > .env
npm run dev                                    # http://localhost:3000
```

Or start both at once with `python start.py`.

## Project structure

```
backend/     FastAPI server, YOLO26s weights (Models/best.pt), Gemini prompts
frontend/    React 19 + Vite app: login, new scan, report, library, PDF export
models-training.ipynb               training the four YOLO26 configurations
Submission_Ready_Preprocessing.ipynb  dataset prep, YOLO labels and augmentation
```

## Stack

YOLO26 (Ultralytics) · PyTorch · FastAPI · React 19 · Vite · jsPDF · Gemini 2.5 Flash

## Team

Laith Abuhannun · Muhammad Ziyan Nadeem · Yael de Nett · Aaditya Thande · Divy Patel · Agharn Singh Marjara

## Disclaimer

FractureScan AI is a student research prototype. It is not approved for clinical use and does not replace a radiologist's judgement. The sample X-rays in the demo come from the public FracAtlas dataset, and the patient names are made up.
