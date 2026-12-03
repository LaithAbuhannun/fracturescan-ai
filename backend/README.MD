# 🦴 X-Ray Fracture Detector — Setup Guide

## 1. Get the project files
Download the project folder from the shared Google Drive and place it somewhere on your computer.
Make sure `best.pt` is inside the Models folder not in the Root 

---

## 2. Create a virtual environment
Open a terminal, navigate to the project folder, and run:

cd path/to/project
python3 -m venv venv


---

## 3. Activate the virtual environment

**Mac/Linux:**

source venv/bin/activate


**Windows:**

venv\Scripts\activate


> You will see `(venv)` appear in your terminal. Do this every time you open a new terminal.

---

## 4. Install dependencies

pip install fastapi uvicorn ultralytics pillow numpy python-multipart requests


---

## 5. Run the server

python main.py


You should see:
```
Model warmed up ✅
INFO: Uvicorn running on http://0.0.0.0:8000
```

The API is now running at **`http://localhost:8000`**. Keep this terminal open while using the app.

---

## Sample `/predict` Response
```json
{
  "filename": "xray.jpg",
  "num_detections": 1,
  "detections": [
    {
      "class_id": 0,
      "class_name": "fractured",
      "confidence": 0.9776,
      "box": {
        "x1": 196.75,
        "y1": 206.99,
        "x2": 236.51,
        "y2": 229.23
      }
    }
  ]
}
```

- **`num_detections`** — number of fractures found in the image
- **`class_name`** — either `fractured` or `normal`
- **`confidence`** — how confident the model is (0 to 1, so 0.9776 = 97.76%)
- **`box`** — pixel coordinates of the fracture on the image (top-left `x1,y1` to bottom-right `x2,y2`)

If no fractures are detected you will get `"num_detections": 0` and an empty `"detections": []`.

## ⚠️ Common Issues

**`ModuleNotFoundError`** — venv is not activated. Run the activate command from step 3 first, then use `python` not `python3`.

**`address already in use`** — the server is already running in another terminal. Close it or restart your computer.

**`best.pt not found`** — make sure the model file is in the same folder as `main.py`.