import React, { useState, useRef, useEffect } from "react";
import { fetchPredict, fetchGeminiAnalysis } from "../services/fetchModel";

const NewScanPage = ({ onComplete }) => {
  const [phase, setPhase] = useState("upload");
  const [uploadedFiles, setUploadedFiles] = useState([]);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [patientAge, setPatientAge] = useState("");
  const [bodyRegion, setBodyRegion] = useState("Wrist");
  const [otherBodyRegion, setOtherBodyRegion] = useState("");
  const [showOtherInput, setShowOtherInput] = useState(false);
  const [notes, setNotes] = useState("");
  const [processingImageIndex, setProcessingImageIndex] = useState(0);
  const [loadingStep, setLoadingStep] = useState("idle");
  const [displayProgress, setDisplayProgress] = useState(0);
  const targetRef = useRef(0);
  const displayRef = useRef(0);
  const loadingStepRef = useRef("idle");
  const phaseStartRef = useRef(0);
  const pendingCompleteRef = useRef(null);
  const fileInputRef = useRef(null);

  const setStep = (step) => {
    loadingStepRef.current = step;
    phaseStartRef.current = performance.now();
    setLoadingStep(step);
  };

  useEffect(() => {
    let rafId;
    const tick = () => {
      const stepName = loadingStepRef.current;

      if (stepName === "yolo") {
        const elapsed = performance.now() - phaseStartRef.current;
        let t;
        if (elapsed < 800) {
          t = (elapsed / 800) * 10;
        } else if (elapsed < 2000) {
          t = 10 + ((elapsed - 800) / 1200) * 4;
        } else if (elapsed < 4500) {
          t = 14 + ((elapsed - 2000) / 2500) * 12;
        } else {
          t = 26 + Math.min((elapsed - 4500) / 1500, 1) * 4;
        }
        targetRef.current = Math.min(t, 30);
      }

      const diff = targetRef.current - displayRef.current;
      if (diff > 0.01) {
        const maxStep =
          stepName === "done"   ? 1.2  :
          stepName === "gemini" ? 0.14 : 0.9;
        const step = Math.min(Math.max(diff * 0.12, 0.03), maxStep);
        displayRef.current = Math.min(displayRef.current + step, targetRef.current);
        setDisplayProgress(displayRef.current);
      }

      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  useEffect(() => {
    if (pendingCompleteRef.current && displayProgress >= 99.5) {
      setDisplayProgress(100);
      const data = pendingCompleteRef.current;
      pendingCompleteRef.current = null;
      setTimeout(() => onComplete(data), 500);
    }
  }, [displayProgress]);

  useEffect(() => {
    if (phase !== "processing") return;

    const imageCount = uploadedFiles.length;
    const baseTrickle = Math.max(0.18, 0.40 - (imageCount - 1) * 0.055);

    const trickleInterval = setInterval(() => {
      if (loadingStepRef.current === "gemini") {
        const p = targetRef.current;
        if (p < 99) {
          const scale = p < 90 ? 1 : Math.pow((99 - p) / 9, 2);
          const trickle = Math.max(baseTrickle * scale, 0.003);
          targetRef.current = Math.min(p + trickle, 99);
        }
      }
    }, 200);

    let spurtTimeoutId;
    const scheduleNextSpurt = () => {
      const minDelay = 2200 + (imageCount - 1) * 350;
      const maxDelay = 5000 + (imageCount - 1) * 600;
      const delay = minDelay + Math.random() * (maxDelay - minDelay);

      spurtTimeoutId = setTimeout(() => {
        if (loadingStepRef.current === "gemini") {
          const p = targetRef.current;
          const headroom = 99 - p;
          if (headroom > 1) {
            const scale = p < 90 ? 1 : Math.pow(headroom / 9, 1.5);
            const spurt = (7 + Math.random() * 7) * scale;
            targetRef.current = Math.min(p + spurt, 99);
          }
        }
        scheduleNextSpurt();
      }, delay);
    };

    scheduleNextSpurt();

    return () => {
      clearInterval(trickleInterval);
      clearTimeout(spurtTimeoutId);
    };
  }, [phase, uploadedFiles.length]);

  useEffect(() => {
    if (phase === "processing") {
      setProcessingImageIndex(0);
      let imgIndex = 0;
      const imageInterval = uploadedFiles.length > 1
        ? setInterval(() => {
            imgIndex = (imgIndex + 1) % uploadedFiles.length;
            setProcessingImageIndex(imgIndex);
          }, 2500)
        : null;
      return () => { if (imageInterval) clearInterval(imageInterval); };
    }
  }, [phase, uploadedFiles.length]);

  const handleFileSelect = (files) => {
    const validFiles = Array.from(files).filter(
      (f) => f.type === "image/jpeg" || f.type === "image/png"
    );
    if (validFiles.length > 0) {
      setUploadedFiles((prev) => [...prev, ...validFiles]);
    }
  };

  const handleRemoveFile = (index, e) => {
    e.stopPropagation();
    setUploadedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const handleDragOver = (e) => {
    e.preventDefault();
  };

  const handleDrop = (e) => {
    e.preventDefault();
    handleFileSelect(e.dataTransfer.files);
  };

  const handleFileInputChange = (e) => {
    handleFileSelect(e.target.files);
    e.target.value = "";
  };

const handleAnalyse = async () => {
  if (uploadedFiles.length === 0) return;


  targetRef.current = 0;
  displayRef.current = 0;
  setDisplayProgress(0);
  setStep("yolo");
  setPhase("processing");

  try {
    const [predictions] = await Promise.all([
      Promise.all(uploadedFiles.map(file => fetchPredict(file))),
      new Promise(r => setTimeout(r, 6000)),
    ]);

    targetRef.current = 30;
    setStep("gemini");

    const resolvedBodyRegion = bodyRegion === "Other" ? otherBodyRegion : bodyRegion;

    const predictionsWithGemini = await Promise.all(
      predictions.map(async (pred, i) => {
        const topDet = pred.detections?.[0];
        try {
          const geminiAnalysis = await fetchGeminiAnalysis(uploadedFiles[i], {
            fractureDetected: !!topDet,
            box: topDet?.box ?? null,
            confidence: topDet?.confidence ?? 0,
            notes,
            bodyRegion: resolvedBodyRegion,
          });
          return { ...pred, geminiAnalysis };
        } catch (err) {
          console.error(`[Gemini] image ${i} failed:`, err.message);
          return { ...pred, geminiAnalysis: undefined };
        }
      })
    );

    pendingCompleteRef.current = {
      patientName: `${firstName} ${lastName}`.trim(),
      patientAge,
      bodyRegion: resolvedBodyRegion,
      notes,
      results: predictionsWithGemini,
      uploadedFiles,
    };
    targetRef.current = 100;
    setStep("done");
  } catch (error) {
    console.error("Prediction failed:", error);
    alert("There was an error analyzing the images. Please try again.");
    setPhase("upload");
  }
};

  const handleBodyRegionChange = (e) => {
    const value = e.target.value;
    if (value === "Other") {
      setShowOtherInput(true);
    } else {
      setBodyRegion(value);
      setOtherBodyRegion("");
    }
  };

  if (phase === "processing") {
    const statusMessage =
      loadingStep === "yolo" ? "Running fracture detection model..." :
      loadingStep === "gemini" ? "Running AI clinical reasoning..." :
      loadingStep === "done" ? "Finalising report..." :
      "Preparing...";

    return (
      <div className="loading-container">
        <div className="processing-card">
          <div className="processing-card-images">
            <img
              className="processing-card-image size-ref"
              src={URL.createObjectURL(uploadedFiles[0])}
              alt=""
            />
            {uploadedFiles.map((file, i) => (
              <img
                key={i}
                className={`processing-card-image ${i === processingImageIndex ? "fade-active" : "fade-hidden"}`}
                src={URL.createObjectURL(file)}
                alt={`X-ray ${i + 1} being analysed`}
              />
            ))}
            <div className="scanner-line"></div>
          </div>
        </div>
        <div className="progress-section">
          <div className="progress-status">{statusMessage}</div>
          <div className="progress-bar-track">
            <div className="progress-bar-fill" style={{ width: `${displayProgress}%` }} />
          </div>
          <div className="progress-footer">
            <span className="progress-percent">{Math.round(displayProgress)}%</span>
            {uploadedFiles.length > 1 && (
              <span className="progress-detail">
                {uploadedFiles.length} image{uploadedFiles.length > 1 ? "s" : ""}
              </span>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="upload-area">
        <div
          className="upload-zone"
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
        >
          <div className="upload-icon">{"\u2601\uFE0F"}</div>
          <h2 className="upload-title">Upload X-Ray Images</h2>
          <p className="upload-subtitle">
            Drag and drop or click to browse — Supports JPEG, PNG (multiple files)
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png"
            multiple
            onChange={handleFileInputChange}
            style={{ display: "none" }}
          />

          {uploadedFiles.length > 0 && (
            <div className="file-previews">
              {uploadedFiles.map((file, index) => (
                <div className="file-preview" key={index}>
                  <img
                    className="file-thumbnail"
                    src={URL.createObjectURL(file)}
                    alt={file.name}
                  />
                  <div className="file-info">
                    <div className="file-name">{"\u2713"} {file.name}</div>
                    <div className="file-size">
                      {(file.size / 1024).toFixed(1)} KB
                    </div>
                  </div>
                  <button
                    className="file-remove"
                    onClick={(e) => handleRemoveFile(index, e)}
                    title="Remove"
                  >
                    {"\u2715"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="patient-info-card">
          <div className="info-row">
            <div className="info-field">
              <label className="info-label">First Name</label>
              <input
                type="text"
                className="info-input"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="Enter first name"
              />
            </div>
            <div className="info-field">
              <label className="info-label">Last Name</label>
              <input
                type="text"
                className="info-input"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Enter last name"
              />
            </div>
          </div>

          <div className="info-row">
            <div className="info-field">
              <label className="info-label">Age</label>
              <input
                type="number"
                className="info-input"
                value={patientAge}
                onChange={(e) => setPatientAge(e.target.value)}
                placeholder="Enter age"
              />
            </div>
            <div className="info-field">
              <label className="info-label">Body Region</label>
              <select
                className="info-select"
                value={bodyRegion}
                onChange={handleBodyRegionChange}
              >
                <option>Wrist</option>
                <option>Hip</option>
                <option>Ankle</option>
                <option>Shoulder</option>
                <option>Spine</option>
                <option>Elbow</option>
                <option>Knee</option>
                {otherBodyRegion && bodyRegion === otherBodyRegion && (
                  <option value={otherBodyRegion}>{otherBodyRegion}</option>
                )}
                <option value="Other">Other...</option>
              </select>
            </div>
          </div>

          <div className="info-row-full">
            <div className="info-field">
              <label className="info-label">Additional Notes</label>
              <textarea
                className="info-textarea"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Additional notes"
              />
            </div>
          </div>
        </div>

        <button
          className="submit-button"
          onClick={handleAnalyse}
          disabled={uploadedFiles.length === 0}
        >
          Analyse X-Ray
        </button>
      </div>

      {showOtherInput && (
        <div
          className="modal-overlay"
          onClick={() => setShowOtherInput(false)}
        >
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Specify Body Region</h3>
            <p className="modal-description">
              Please enter the specific body region for this X-ray analysis.
            </p>
            <input
              type="text"
              className="modal-input"
              placeholder="e.g., Left Ankle, Right Shoulder..."
              value={otherBodyRegion}
              onChange={(e) => setOtherBodyRegion(e.target.value)}
              autoFocus
            />
            <div className="modal-buttons">
              <button
                className="modal-button modal-button-cancel"
                onClick={() => {
                  setShowOtherInput(false);
                  if (!otherBodyRegion.trim() || bodyRegion === "Other") {
                    setBodyRegion("Wrist");
                    setOtherBodyRegion("");
                  }
                }}
              >
                Cancel
              </button>
              <button
                className="modal-button modal-button-confirm"
                onClick={() => {
                  if (otherBodyRegion.trim()) setBodyRegion(otherBodyRegion.trim());
                  else setBodyRegion("Wrist");
                  setShowOtherInput(false);
                }}
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default NewScanPage;
