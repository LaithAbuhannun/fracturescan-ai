import React, { useState, useRef, useEffect } from "react";
import { jsPDF } from "jspdf";

const ReportPage = ({
  selectedPatient,
  patientName,
  bodyRegion,
  otherBodyRegion,
  patientAge,
  predictions,
  uploadedFiles,
  notes,
  onNewScan,
  onBackToLibrary,
  onRegionDecision,
  onAnnotatedImageReady,
}) => {
  const [imageView, setImageView] = useState("annotated");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [confidenceDisplay, setConfidenceDisplay] = useState(0);
  const [scrollbarVisible, setScrollbarVisible] = useState(false);
  const [thumbStyle, setThumbStyle] = useState({ top: 0, height: 0 });
  const [annotatedImageUrls, setAnnotatedImageUrls] = useState({});
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [regionMismatch, setRegionMismatch] = useState(null);
  const [effectiveRegion, setEffectiveRegion] = useState(null);
  const regionMismatchChecked = useRef(false);
  const isDraggingRef = useRef(false);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const imageDisplayRef = useRef(null);
  const findingsPanelRef = useRef(null);
  const scrollTimeoutRef = useRef(null);

  const activeResult = selectedPatient
    ? selectedPatient.predictions?.[activeImageIndex]
    : predictions?.[activeImageIndex];

  const hasFracture = selectedPatient
    ? (activeResult ? (activeResult.num_detections ?? 0) > 0 : selectedPatient.result === "Fracture")
    : (activeResult?.num_detections ?? 0) > 0;

  const topDetection = activeResult?.detections?.[0] ?? null;
  const confidence   = selectedPatient && !activeResult
    ? selectedPatient.confidence
    : (topDetection ? Math.round(topDetection.confidence * 100) : 0);
  const classLabel   = topDetection?.class_name
    ? topDetection.class_name.charAt(0).toUpperCase() + topDetection.class_name.slice(1)
    : "—";

  const originalImageUrl = selectedPatient
    ? (selectedPatient.images?.[activeImageIndex] ?? selectedPatient.image ?? null)
    : (uploadedFiles?.[activeImageIndex] ? URL.createObjectURL(uploadedFiles[activeImageIndex]) : null);

  const annotatedImageUrl = annotatedImageUrls[activeImageIndex]
    ?? (selectedPatient?.annotatedImages?.[activeImageIndex] ?? null);

  useEffect(() => {
    if (!originalImageUrl || !activeResult) return;
    if (annotatedImageUrls[activeImageIndex]) return;
    if (selectedPatient?.annotatedImages?.[activeImageIndex]) return;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width  = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0);

      activeResult.detections?.forEach((det) => {
        const { x1, y1, x2, y2 } = det.box;
        const lw = Math.max(img.naturalWidth / 200, 2);
        ctx.strokeStyle = "#D4A843";
        ctx.lineWidth   = lw;
        ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);

        const label = `${det.class_name}  ${Math.round(det.confidence * 100)}%`;
        const fontSize = Math.max(img.naturalWidth / 40, 12);
        ctx.font      = `bold ${fontSize}px sans-serif`;
        const textY   = y1 > fontSize + lw * 2 ? y1 - lw * 2 : y2 + fontSize;
        ctx.fillStyle = "#D4A843";
        ctx.fillText(label, x1 + lw, textY);
      });

      const dataUrl = canvas.toDataURL();
      setAnnotatedImageUrls((prev) => ({ ...prev, [activeImageIndex]: dataUrl }));
      onAnnotatedImageReady?.(dataUrl, activeImageIndex);
    };
    img.src = originalImageUrl;
  }, [originalImageUrl, activeImageIndex, predictions, selectedPatient]);

  useEffect(() => {
    setConfidenceDisplay(0);
    const raf = requestAnimationFrame(() =>
      requestAnimationFrame(() => setConfidenceDisplay(confidence))
    );
    return () => cancelAnimationFrame(raf);
  }, [confidence]);

  useEffect(() => {
    const el = imageDisplayRef.current;
    if (!el) return;
    const onWheel = (e) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? 0.9 : 1.1;
      setZoom((prev) => {
        const next = Math.min(Math.max(prev * delta, 1), 5);
        zoomRef.current = next;
        return next;
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  useEffect(() => {
    const onMouseMove = (e) => {
      if (!isDraggingRef.current) return;
      const p = {
        x: e.clientX - dragStartRef.current.x,
        y: e.clientY - dragStartRef.current.y,
      };
      panRef.current = p;
      setPan(p);
    };
    const onMouseUp = () => {
      isDraggingRef.current = false;
      setIsDragging(false);
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => { if (e.key === "Escape") setIsFullscreen(false); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const el = findingsPanelRef.current;
    if (!el) return;
    const updateThumb = () => {
      const { scrollTop, scrollHeight, clientHeight } = el;
      if (scrollHeight <= clientHeight) return;
      const thumbHeight = Math.max((clientHeight / scrollHeight) * clientHeight, 30);
      const maxScroll   = scrollHeight - clientHeight;
      const thumbTop    = (scrollTop / maxScroll) * (clientHeight - thumbHeight);
      setThumbStyle({ top: thumbTop, height: thumbHeight });
    };
    const onScroll = () => {
      setScrollbarVisible(true);
      updateThumb();
      clearTimeout(scrollTimeoutRef.current);
      scrollTimeoutRef.current = setTimeout(() => setScrollbarVisible(false), 1000);
    };
    updateThumb();
    el.addEventListener("scroll", onScroll);
    return () => {
      el.removeEventListener("scroll", onScroll);
      clearTimeout(scrollTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    if (regionMismatchChecked.current) return;
    if (selectedPatient?.regionMismatchDismissed) {
      regionMismatchChecked.current = true;
      return;
    }
    const allResults = selectedPatient ? selectedPatient.predictions : predictions;
    if (!allResults?.length) return;
    const firstWithGemini = allResults.find(r => r?.geminiAnalysis?.detected_region);
    if (!firstWithGemini) return;
    const selected = selectedPatient ? selectedPatient.location : (bodyRegion || "");
    const detected = firstWithGemini.geminiAnalysis.detected_region;
    if (detected && detected.toLowerCase().trim() !== selected.toLowerCase().trim()) {
      regionMismatchChecked.current = true;
      setRegionMismatch({ selected, detected });
    } else {
      regionMismatchChecked.current = true;
    }
  }, [predictions, selectedPatient, bodyRegion]);

  const handleMouseDown = (e) => {
    e.preventDefault();
    isDraggingRef.current = true;
    dragStartRef.current  = { x: e.clientX - panRef.current.x, y: e.clientY - panRef.current.y };
    setIsDragging(true);
  };

  const resetView = () => {
    setZoom(1); zoomRef.current = 1;
    setPan({ x: 0, y: 0 }); panRef.current = { x: 0, y: 0 };
  };

  const resolveImageSrc = () => {
    if (imageView === "original") return originalImageUrl;
    return annotatedImageUrl ?? originalImageUrl;
  };

  const handleDownloadAnnotated = () => {
    const src = annotatedImageUrl ?? originalImageUrl;
    if (!src) return;
    const a = document.createElement("a");
    a.href     = src;
    a.download = `FractureScan_Annotated_${patientName || "image"}.png`;
    a.click();
  };

  const handleDownloadPDF = async () => {
    const doc = new jsPDF();
    const goldColor = [212, 168, 67];
    const darkColor = [13, 13, 13];
    const pageH = 297;
    const margin = 20;
    const contentW = 165;

    let yPos = 0;

    const ensureSpace = (needed) => {
      if (yPos + needed > pageH - 15) { doc.addPage(); yPos = 20; }
    };

    const drawSectionHeader = (title, minContentAfter = 40) => {
      ensureSpace(12 + minContentAfter);
      doc.setFillColor(...goldColor);
      doc.rect(margin, yPos - 5, 170, 8, "F");
      doc.setTextColor(0, 0, 0);
      doc.setFontSize(13);
      doc.setFont("helvetica", "bold");
      const lines = doc.splitTextToSize(title, 160);
      doc.text(lines[0], margin + 5, yPos);
      yPos += 12;
    };

    const drawWrappedField = (label, value, labelWidth = 45) => {
      if (!value) return;
      ensureSpace(12);
      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      doc.text(label, margin + 5, yPos);
      doc.setFont("helvetica", "normal");
      const wrapped = doc.splitTextToSize(value, contentW - labelWidth);
      doc.text(wrapped, margin + 5 + labelWidth, yPos);
      yPos += wrapped.length * 5 + 4;
    };

    const drawTextBlock = (label, text) => {
      if (!text) return;
      ensureSpace(20);
      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      doc.text(label, margin + 5, yPos);
      yPos += 6;
      doc.setFont("helvetica", "normal");
      const lines = doc.splitTextToSize(text, contentW);
      for (let l = 0; l < lines.length; l++) {
        ensureSpace(6);
        doc.text(lines[l], margin + 5, yPos);
        yPos += 5;
      }
      yPos += 4;
    };

    const toDataUrl = (src) => new Promise((resolve) => {
      if (!src) { resolve(null); return; }
      if (src.startsWith("data:")) { resolve(src); return; }
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        try {
          const c = document.createElement("canvas");
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          c.getContext("2d").drawImage(img, 0, 0);
          resolve(c.toDataURL("image/jpeg", 0.92));
        } catch { resolve(null); }
      };
      img.onerror = () => resolve(null);
      img.src = src;
    });

    const allResults = selectedPatient ? selectedPatient.predictions : predictions;
    const imageCount = allResults?.length || 0;

    const origDataUrls = [];
    const annotDataUrls = [];
    for (let i = 0; i < imageCount; i++) {
      const origSrc = selectedPatient
        ? (selectedPatient.images?.[i] ?? null)
        : (uploadedFiles?.[i] ? URL.createObjectURL(uploadedFiles[i]) : null);
      const annotSrc = annotatedImageUrls[i]
        ?? (selectedPatient?.annotatedImages?.[i] ?? null);
      origDataUrls.push(toDataUrl(origSrc));
      annotDataUrls.push(toDataUrl(annotSrc));
    }
    const origUrls  = await Promise.all(origDataUrls);
    const annotUrls = await Promise.all(annotDataUrls);

    const maxImgW = 75, maxImgH = 85;
    const calcDims = (img) => {
      const ar = img.width / img.height;
      let w = maxImgW, h = w / ar;
      if (h > maxImgH) { h = maxImgH; w = h * ar; }
      return { width: w, height: h };
    };
    const loadImg = (dataUrl) => new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = dataUrl;
    });

    doc.setFillColor(...darkColor);
    doc.rect(0, 0, 210, 40, "F");
    doc.setTextColor(...goldColor);
    doc.setFontSize(24);
    doc.setFont("helvetica", "bold");
    doc.text("FractureScan AI", margin, 20);
    doc.setFontSize(12);
    doc.setFont("helvetica", "normal");
    doc.text("Fracture Detection Report", margin, 30);
    doc.setTextColor(0, 0, 0);

    yPos = 50;
    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    doc.text(`Report Generated: ${new Date().toLocaleString()}`, margin, yPos); yPos += 7;
    if (displayName && displayName !== "Detection Summary") {
      doc.text(`Patient Name: ${displayName}`, margin, yPos); yPos += 7;
    }
    if (displayAge) { doc.text(`Patient Age: ${displayAge}`, margin, yPos); yPos += 7; }
    doc.text(`Body Region: ${displayLocation}`, margin, yPos); yPos += 7;
    if (displayNotes) {
      const notesLines = doc.splitTextToSize(`Clinical Notes: ${displayNotes}`, contentW);
      for (const line of notesLines) { doc.text(line, margin, yPos); yPos += 5; }
      yPos += 2;
    }
    yPos += 8;

    const anyFracture = (allResults ?? []).some(r => (r?.num_detections ?? 0) > 0);
    drawSectionHeader("OVERALL SUMMARY", 20);
    doc.setFontSize(11);
    doc.setFont("helvetica", "normal");
    doc.text(`Images Analysed: ${imageCount}`, margin + 5, yPos); yPos += 7;
    doc.text(`Overall Status: ${anyFracture ? "FRACTURE DETECTED" : "NO FRACTURE DETECTED"}`, margin + 5, yPos);
    yPos += 14;

    for (let i = 0; i < imageCount; i++) {
      const result = allResults[i];
      const imgTopDet = result?.detections?.[0] ?? null;
      const imgHasFracture = (result?.num_detections ?? 0) > 0;
      const imgConfidence = imgTopDet ? Math.round(imgTopDet.confidence * 100) : 0;
      const imgClassLabel = imgTopDet?.class_name
        ? imgTopDet.class_name.charAt(0).toUpperCase() + imgTopDet.class_name.slice(1)
        : "No fracture identified";
      const gemini = result?.geminiAnalysis;
      const fName = selectedPatient
        ? selectedPatient.fileNames?.[i]
        : uploadedFiles?.[i]?.name;

      if (i > 0) { doc.addPage(); yPos = 20; }
      drawSectionHeader(`IMAGE ${i + 1}${fName ? `  —  ${fName}` : ""}`, 50);

      const origUrl  = origUrls[i];
      const annotUrl = annotUrls[i];

      if (origUrl) {
        try {
          const origImg  = await loadImg(origUrl);
          const origDims = calcDims(origImg);
          ensureSpace(origDims.height + 15);
          doc.setFontSize(10);
          doc.setFont("helvetica", "bold");
          doc.text("Original:", margin + 5, yPos);

          if (annotUrl) {
            doc.text("Annotated:", 115, yPos);
          }
          yPos += 5;

          doc.addImage(origUrl, "JPEG", margin + 5, yPos, origDims.width, origDims.height);

          if (annotUrl) {
            const annotImg  = await loadImg(annotUrl);
            const annotDims = calcDims(annotImg);
            doc.addImage(annotUrl, "JPEG", 115, yPos, annotDims.width, annotDims.height);
            yPos += Math.max(origDims.height, annotDims.height) + 8;
          } else {
            yPos += origDims.height + 8;
          }
        } catch {
          doc.setFontSize(9);
          doc.setFont("helvetica", "italic");
          doc.setTextColor(120, 120, 120);
          doc.text("Could not embed image in PDF.", margin + 5, yPos);
          doc.setTextColor(0, 0, 0);
          yPos += 8;
        }
      }

      ensureSpace(25);
      doc.setFontSize(10);
      doc.setFont("helvetica", "bold");
      doc.text("Status:", margin + 5, yPos);
      doc.setFont("helvetica", "normal");
      doc.text(imgHasFracture ? "FRACTURE DETECTED" : "NO FRACTURE", margin + 5 + 25, yPos);
      yPos += 6;
      doc.setFont("helvetica", "bold");
      doc.text("Confidence:", margin + 5, yPos);
      doc.setFont("helvetica", "normal");
      doc.text(`${imgConfidence}%`, margin + 5 + 35, yPos);
      doc.setFont("helvetica", "bold");
      doc.text("Classification:", margin + 5 + 60, yPos);
      doc.setFont("helvetica", "normal");
      doc.text(imgClassLabel, margin + 5 + 105, yPos);
      yPos += 10;

      if (gemini?.identified_bones?.length > 0) {
        drawWrappedField("Identified Bones:", gemini.identified_bones.join(", "), 50);
      }

      if (gemini?.detailed_findings) {
        drawTextBlock("Detailed Findings:", gemini.detailed_findings);
      }

      if (gemini?.model_reasoning) {
        drawTextBlock("Model Reasoning:", gemini.model_reasoning);
      }

      if (!gemini) {
        const fallback = imgHasFracture
          ? "The AI model has detected a fracture in this radiograph. Clinical correlation and review by a qualified radiologist is strongly recommended."
          : "No fracture was identified in this radiograph. Clinical correlation is still recommended if symptoms persist.";
        drawTextBlock("Findings:", fallback);
      }
    }

    drawSectionHeader("RECOMMENDATIONS", 35);
    doc.setFontSize(10);
    doc.setFont("helvetica", "normal");
    const recs = ["\u2022 Clinical correlation recommended"];
    if (anyFracture) {
      recs.push(
        "\u2022 Consider CT scan if surgical planning required",
        "\u2022 Follow-up imaging in 7-10 days to assess healing",
        "\u2022 Orthopaedic referral advised",
      );
    } else {
      recs.push(
        "\u2022 If symptoms persist, further imaging may be warranted",
        "\u2022 Monitor patient and reassess if clinical presentation changes",
      );
    }
    for (const r of recs) { doc.text(r, margin + 5, yPos); yPos += 7; }
    yPos += 6;

    ensureSpace(25);
    doc.setFillColor(240, 240, 240);
    doc.rect(margin, yPos - 5, 170, 22, "F");
    doc.setFontSize(8);
    doc.setFont("helvetica", "italic");
    const disclaimer = "DISCLAIMER: FractureScan AI is for educational and research purposes only. This tool is not a substitute for professional medical diagnosis. Always consult a qualified medical professional.";
    doc.text(doc.splitTextToSize(disclaimer, 160), margin + 5, yPos);

    const pdfName = `FractureScan_Report_${displayName || "Patient"}_${new Date().toISOString().split("T")[0]}.pdf`;
    doc.save(pdfName);
  };

  const displayName       = selectedPatient ? selectedPatient.name : (patientName || "Detection Summary");
  const displayAge        = selectedPatient ? selectedPatient.age  : patientAge;
  const displayLocation   = effectiveRegion ?? (selectedPatient ? selectedPatient.location : (bodyRegion || "—"));
  const displayNotes      = selectedPatient ? selectedPatient.notes : (notes || "");
  const displayClassification = selectedPatient
    ? selectedPatient.classification
    : (hasFracture ? classLabel : "No fracture identified");

  return (
    <div className="results-layout">
      {regionMismatch && (
        <div className="modal-overlay" style={{ zIndex: 200 }}>
          <div className="modal-content" style={{ maxWidth: "420px" }}>
            <h3 className="modal-title">Body Region Mismatch</h3>
            <p className="modal-description">
              You selected <strong style={{ color: "#D4A843" }}>{regionMismatch.selected}</strong>, but the AI has identified the region in this X-ray as <strong style={{ color: "#81C784" }}>{regionMismatch.detected}</strong>.
            </p>
            <p className="modal-description" style={{ marginTop: "6px", fontSize: "12px", color: "#888" }}>
              Would you like to update the region label to match the AI's assessment?
            </p>
            <div className="modal-buttons">
              <button
                className="modal-button modal-button-cancel"
                onClick={() => {
                  setRegionMismatch(null);
                  onRegionDecision?.({ accepted: false });
                }}
              >
                Keep "{regionMismatch.selected}"
              </button>
              <button
                className="modal-button modal-button-confirm"
                onClick={() => {
                  setEffectiveRegion(regionMismatch.detected);
                  setRegionMismatch(null);
                  onRegionDecision?.({ accepted: true, detected: regionMismatch.detected });
                }}
              >
                Use "{regionMismatch.detected}"
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="left-column">
        {(() => {
          const tabNames = selectedPatient
            ? selectedPatient.fileNames
            : uploadedFiles?.map((f) => f.name);
          if (!tabNames || tabNames.length <= 1) return null;
          const allResults = selectedPatient
            ? selectedPatient.predictions
            : predictions;
          return (
            <div className="image-tabs">
              {tabNames.map((name, i) => {
                const tabHasFracture = (allResults?.[i]?.num_detections ?? 0) > 0;
                const borderColor = tabHasFracture ? "#E57373" : "#81C784";
                return (
                  <button
                    key={i}
                    className={`image-tab${i === activeImageIndex ? " active" : ""}`}
                    onClick={() => { setActiveImageIndex(i); setImageView("annotated"); }}
                    title={name}
                    style={{ borderColor }}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          );
        })()}
        <div className={`image-viewer-panel${isFullscreen ? " fullscreen" : ""}`}>
          <div
            ref={imageDisplayRef}
            className={`image-display ${isDragging ? "dragging" : ""}`}
            onMouseDown={handleMouseDown}
          >
            <div
              className="xray-image"
              style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
            >
              <img
                src={resolveImageSrc()}
                alt={imageView === "original" ? "X-Ray Image" : "Annotated X-Ray"}
                className="xray-display-image"
              />
            </div>

            <div className="zoom-indicator">{Math.round(zoom * 100)}%</div>

            <div className="image-corner-buttons">
              <button
                className="corner-btn"
                title={imageView === "annotated" ? "Switch to Original" : "Switch to Annotated"}
                onClick={(e) => {
                  e.stopPropagation();
                  setImageView((v) => v === "annotated" ? "original" : "annotated");
                }}
              >
                {imageView === "annotated" ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10"/><path d="M9 9l6 6M15 9l-6 6"/>
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
                  </svg>
                )}
              </button>
              <button
                className="corner-btn"
                title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                onClick={(e) => { e.stopPropagation(); setIsFullscreen((f) => !f); }}
              >
                {isFullscreen ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/>
                    <line x1="10" y1="14" x2="3" y2="21"/><line x1="21" y1="3" x2="14" y2="10"/>
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/>
                    <line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>
                  </svg>
                )}
              </button>
            </div>

            {isFullscreen && (
              <button className="fullscreen-reset-btn" onClick={resetView}>Reset View</button>
            )}
          </div>
        </div>

        <div className="image-toolbar" style={{ marginTop: "16px" }}>
          <button className="toolbar-button" onClick={handleDownloadAnnotated}>
            Download Annotated Image
          </button>
          <button className="toolbar-button" onClick={handleDownloadPDF}>
            Download Report (PDF)
          </button>
          <button className="reset-view-button" onClick={resetView}>Reset View</button>
        </div>
      </div>

      <div className="findings-panel-wrapper">
        <div className={`findings-scrollbar ${scrollbarVisible ? "visible" : ""}`}>
          <div className="findings-scrollbar-thumb" style={{ top: thumbStyle.top, height: thumbStyle.height }} />
        </div>
        <div className="findings-panel" ref={findingsPanelRef}>

          <div className="findings-card">
            <div className="card-header">
              <h3 className="card-title">
                {displayName}
                {displayAge && (
                  <span style={{ color: "#A0A0A0", fontWeight: 400, fontSize: "13px", marginLeft: "8px" }}>
                    {"\u00B7"} Age {displayAge}
                  </span>
                )}
              </h3>
              <span className={`status-badge ${hasFracture ? "status-badge-fracture" : "status-badge-normal"}`}>
                {hasFracture ? "FRACTURE DETECTED" : "NO FRACTURE"}
              </span>
            </div>

            <div className="confidence-display">
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "6px" }}>
                <div style={{ fontSize: "11px", fontFamily: "JetBrains Mono, monospace", color: "#A0A0A0", letterSpacing: "0.1em", textTransform: "uppercase" }}>
                  Confidence
                </div>
                <div className="confidence-circle">
                  <svg width="80" height="80">
                    <circle className="confidence-bg" cx="40" cy="40" r="33" />
                    <circle
                      className="confidence-progress"
                      cx="40" cy="40" r="33"
                      style={{ strokeDashoffset: 207.3 * (1 - confidenceDisplay / 100) }}
                    />
                  </svg>
                  <div className="confidence-text">{confidence}%</div>
                </div>
              </div>

              <div className="confidence-details">
                <div className="detail-item">
                  <div className="detail-label">LOCATION</div>
                  <div className="detail-value">{displayLocation}</div>
                </div>
                <div className="detail-item">
                  <div className="detail-label">CLASSIFICATION</div>
                  <div className="detail-value">{displayClassification}</div>
                </div>
              </div>
            </div>
            {displayNotes && (
              <div style={{ marginTop: "14px", borderTop: "1px solid rgba(255,255,255,0.06)", paddingTop: "12px" }}>
                <div style={{ fontSize: "11px", fontFamily: "JetBrains Mono, monospace", color: "#A0A0A0", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: "6px" }}>
                  Clinical Notes
                </div>
                <p style={{ margin: 0, fontSize: "13px", color: "#D0D0D0", lineHeight: "1.5" }}>
                  {displayNotes}
                </p>
              </div>
            )}
          </div>

          <div className="findings-card">
            <div className="card-header">
              <h3 className="card-title">Detailed Findings</h3>
              {activeResult?.geminiAnalysis && (
                <span style={{ fontSize: "11px", color: "#D4A843", fontFamily: "JetBrains Mono, monospace", letterSpacing: "0.05em" }}>
                  AI ANALYSIS
                </span>
              )}
              {activeResult?.geminiAnalysis === null && (
                <span style={{ fontSize: "11px", color: "#A0A0A0", fontFamily: "JetBrains Mono, monospace" }}>
                  Analysing...
                </span>
              )}
            </div>
            {activeResult?.geminiAnalysis ? (
              <div>
                {hasFracture && activeResult.geminiAnalysis.identified_bones?.length > 0 && (
                  <div style={{ marginBottom: "14px" }}>
                    <div style={{ fontSize: "11px", fontFamily: "JetBrains Mono, monospace", color: "#A0A0A0", letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: "8px" }}>
                      Identified Bones
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                      {activeResult.geminiAnalysis.identified_bones.map((bone, i) => (
                        <span
                          key={i}
                          style={{
                            background: "rgba(212,168,67,0.12)",
                            border: "1px solid rgba(212,168,67,0.35)",
                            color: "#D4A843",
                            borderRadius: "4px",
                            padding: "3px 10px",
                            fontSize: "12px",
                            fontFamily: "JetBrains Mono, monospace",
                          }}
                        >
                          {bone}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <p className="findings-text" style={{ margin: 0 }}>
                  {activeResult.geminiAnalysis.detailed_findings ?? activeResult.geminiAnalysis.model_reasoning}
                </p>
              </div>
            ) : activeResult?.geminiAnalysis === null ? (
              <p className="findings-text" style={{ color: "#A0A0A0", fontStyle: "italic" }}>
                Running AI clinical analysis — this may take a few seconds...
              </p>
            ) : (
              <p className="findings-text">
                {hasFracture
                  ? "The AI model has detected a fracture in the submitted radiograph. A high-confidence detection was made based on identified discontinuities in the cortical bone structure. Bounding box annotations indicate the region of interest. Clinical correlation and review by a qualified radiologist is strongly recommended before any treatment decisions are made."
                  : "No fracture was identified in the submitted radiograph. The AI model found no significant cortical discontinuities or bone structure abnormalities meeting the detection threshold. Clinical correlation is still recommended if the patient is symptomatic."}
              </p>
            )}
          </div>

          <div className="findings-card">
            <div className="card-header">
              <h3 className="card-title">Model Reasoning</h3>
              {activeResult?.geminiAnalysis && (
                <span style={{ fontSize: "11px", color: "#D4A843", fontFamily: "JetBrains Mono, monospace", letterSpacing: "0.05em" }}>
                  AI ANALYSIS
                </span>
              )}
              {activeResult?.geminiAnalysis === null && (
                <span style={{ fontSize: "11px", color: "#A0A0A0", fontFamily: "JetBrains Mono, monospace" }}>
                  Analysing...
                </span>
              )}
            </div>
            {activeResult?.geminiAnalysis ? (
              <div>
                <div style={{ marginBottom: "10px", display: "flex", gap: "12px", flexWrap: "wrap" }}>
                  <div style={{ fontSize: "11px", fontFamily: "JetBrains Mono, monospace", color: "#A0A0A0" }}>
                    Detection: <span style={{ color: hasFracture ? "#E57373" : "#81C784" }}>
                      {hasFracture ? "FRACTURE" : "NO FRACTURE"}
                    </span>
                  </div>
                  {hasFracture && (
                    <div style={{ fontSize: "11px", fontFamily: "JetBrains Mono, monospace", color: "#A0A0A0" }}>
                      Confidence: <span style={{ color: "#D4A843" }}>{confidence}%</span>
                    </div>
                  )}
                </div>
                <p className="findings-text" style={{ margin: 0 }}>
                  {activeResult.geminiAnalysis.model_reasoning}
                </p>
              </div>
            ) : activeResult?.geminiAnalysis === null ? (
              <p className="findings-text" style={{ color: "#A0A0A0", fontStyle: "italic" }}>
                Running AI clinical analysis — this may take a few seconds...
              </p>
            ) : (
              <p className="findings-text">
                {hasFracture
                  ? `The YOLO26s detection model identified a region of interest with ${confidence}% confidence. The model flagged discontinuities consistent with cortical fracture. Detection is based on learned features from annotated radiograph training data.`
                  : "The YOLO26s detection model processed the radiograph and found no detections above the confidence threshold. No bounding boxes were produced."}
              </p>
            )}
          </div>

          <div className="findings-card">
            <div className="card-header">
              <h3 className="card-title">Recommendations</h3>
            </div>
            <ul className="recommendations-list">
              <li>Clinical correlation recommended</li>
              {hasFracture ? (
                <>
                  <li>Consider CT scan if surgical planning required</li>
                  <li>Follow-up imaging in 7–10 days to assess healing</li>
                  <li>Orthopaedic referral advised</li>
                </>
              ) : (
                <>
                  <li>If symptoms persist, further imaging may be warranted</li>
                  <li>Monitor patient and reassess if clinical presentation changes</li>
                </>
              )}
            </ul>
          </div>

        </div>
      </div>
    </div>
  );
};

export default ReportPage;
