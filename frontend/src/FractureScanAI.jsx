import React, { useState, useRef, useEffect } from "react";
import "./styles.css";
import LoginPage from "./pages/LoginPage";
import LibraryPage from "./pages/LibraryPage";
import NewScanPage from "./pages/NewScanPage";
import ReportPage from "./pages/ReportPage";
import { saveReport, loadReports, deleteReport, patchAnnotatedImages, patchReportLocation, patchReportDismissed } from "./services/reportsService";

const FractureScanAI = () => {
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [currentView, setCurrentView] = useState("scans");
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [scanFormData, setScanFormData] = useState({});
  const [libraryPatients, setLibraryPatients] = useState([]);
  const [sessionHistory, setSessionHistory] = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const profileHideTimer = useRef(null);
  const mainContentRef = useRef(null);
  const scrollTimeoutRef = useRef(null);
  const [scrollbarVisible, setScrollbarVisible] = useState(false);
  const [thumbStyle, setThumbStyle] = useState({ top: 0, height: 0 });

  useEffect(() => {
    const el = mainContentRef.current;
    if (!el || currentView === "results") return;
    const updateThumb = () => {
      const { scrollTop, scrollHeight, clientHeight } = el;
      if (scrollHeight <= clientHeight) return;
      const thumbHeight = Math.max((clientHeight / scrollHeight) * clientHeight, 30);
      const maxScroll = scrollHeight - clientHeight;
      const thumbTop = (scrollTop / maxScroll) * (clientHeight - thumbHeight);
      setThumbStyle({ top: thumbTop, height: thumbHeight });
    };
    const onScroll = () => {
      setScrollbarVisible(true);
      updateThumb();
      clearTimeout(scrollTimeoutRef.current);
      scrollTimeoutRef.current = setTimeout(() => setScrollbarVisible(false), 1000);
    };
    el.scrollTop = 0;
    setScrollbarVisible(false);
    updateThumb();
    el.addEventListener("scroll", onScroll);
    return () => {
      el.removeEventListener("scroll", onScroll);
      clearTimeout(scrollTimeoutRef.current);
    };
  }, [currentView]);

  useEffect(() => {
    if (!isLoggedIn) return;
    loadReports()
      .then((saved) => {
        if (saved.length > 0) setLibraryPatients(saved);
      })
      .catch(() => {});
  }, [isLoggedIn]);

  if (!isLoggedIn) {
    return <LoginPage onLogin={() => setIsLoggedIn(true)} />;
  }

  const handleSelectPatient = (patient) => {
    setSelectedPatient(patient);
    setCurrentView("results");
  };

  const handleNewScan = () => {
    setSelectedPatient(null);
    setScanFormData({});
    setCurrentView("upload");
  };

  const handleScanComplete = (formData) => {
    setScanFormData(formData);
    const firstResult = formData.results?.[0];
    const hasFracture = (formData.results ?? []).some(r => (r?.num_detections ?? 0) > 0);
    const fracturedResult = (formData.results ?? []).find(r => (r?.num_detections ?? 0) > 0) ?? firstResult;
    const topDetection = fracturedResult?.detections?.[0] ?? null;
    const confidence = topDetection ? Math.round(topDetection.confidence * 100) : 0;
    const classLabel = topDetection?.class_name
      ? topDetection.class_name.charAt(0).toUpperCase() + topDetection.class_name.slice(1)
      : "No fracture identified";

    const uploadedFiles = formData.uploadedFiles || [];
    const allImageUrls = uploadedFiles.map((f) => URL.createObjectURL(f));

    const newPatient = {
      id: Date.now(),
      name: formData.patientName || "Unknown",
      age: formData.patientAge || "—",
      location: formData.bodyRegion || "—",
      bodyRegion: formData.bodyRegion || "—",
      result: hasFracture ? "Fracture" : "Normal",
      classification: hasFracture ? classLabel : "No fracture identified",
      confidence,
      timestamp: new Date().toISOString(),
      image: allImageUrls[0] ?? null,
      images: allImageUrls,
      fileNames: uploadedFiles.map((f) => f.name),
      annotatedImages: new Array(uploadedFiles.length).fill(null),
      notes: formData.notes || "",
      predictions: formData.results || [],
    };

    setLibraryPatients((prev) => [newPatient, ...prev]);

    saveReport({
      patient: newPatient,
      uploadedFiles,
      annotatedB64s: new Array(uploadedFiles.length).fill(""),
    }).catch(() => {});

    const now = new Date();
    const timestamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    setSessionHistory((prev) => [
      {
        id: newPatient.id,
        patientName: newPatient.name,
        timestamp,
        result: newPatient.result,
        thumbnail: hasFracture ? "#8B4513" : "#4A5568",
      },
      ...prev,
    ].slice(0, 10));

    setCurrentView("results");
  };

  const handleBackToLibrary = () => {
    setCurrentView("scans");
  };

  const handleDeletePatients = (ids) => {
    const idSet = new Set(ids);
    setLibraryPatients((prev) => prev.filter((p) => !idSet.has(p.id)));
    setSessionHistory((prev) => prev.filter((h) => !idSet.has(h.id)));
    ids.forEach((id) => deleteReport(id).catch(() => {}));
  };

  const handleRegionDecision = ({ accepted, detected }) => {
    const patientId = selectedPatient?.id ?? libraryPatients[0]?.id;
    if (!patientId) return;

    setLibraryPatients((prev) =>
      prev.map((p) => {
        if (p.id !== patientId) return p;
        if (accepted) return { ...p, location: detected, regionMismatchDismissed: true };
        return { ...p, regionMismatchDismissed: true };
      })
    );

    if (selectedPatient) {
      setSelectedPatient((prev) => {
        if (!prev || prev.id !== patientId) return prev;
        if (accepted) return { ...prev, location: detected, regionMismatchDismissed: true };
        return { ...prev, regionMismatchDismissed: true };
      });
    }

    if (accepted) {
      patchReportLocation(patientId, detected).catch(() => {});
    }
    patchReportDismissed(patientId).catch(() => {});
  };

  const handleAnnotatedImageReady = (url, index) => {
    setLibraryPatients((prev) => {
      if (prev.length === 0) return prev;
      const p = prev[0];
      const newAnnotatedImages = [...(p.annotatedImages ?? new Array(p.images?.length ?? 1).fill(null))];
      newAnnotatedImages[index] = url;
      const updated = {
        ...p,
        annotatedImages: newAnnotatedImages,
        annotatedImage: index === 0 ? url : (p.annotatedImage ?? null),
      };
      patchAnnotatedImages(p.id, newAnnotatedImages.map((a) => a ?? "")).catch(() => {});
      return [updated, ...prev.slice(1)];
    });
  };

  return (
    <div className="app-container fade-in">
      <nav className="top-nav">
        <div className="nav-left">
          <div className="nav-logo">FractureScan AI</div>
          <div className="nav-dot"></div>
        </div>

        <div className={`nav-center ${mobileMenuOpen ? "mobile-open" : ""}`}>
        </div>

        <div className="nav-right">
          <a
            className={`nav-link ${currentView === "scans" ? "active" : ""}`}
            style={{ paddingRight: "16px" }}
            onClick={() => {
              setCurrentView("scans");
              setMobileMenuOpen(false);
            }}
          >
            Library
          </a>
          <div
            className="profile-wrapper"
            onMouseEnter={() => {
              clearTimeout(profileHideTimer.current);
            }}
            onMouseLeave={() => {
              profileHideTimer.current = setTimeout(
                () => setShowProfileMenu(false),
                700,
              );
            }}
          >
            <div
              className="user-avatar"
              style={{ cursor: "pointer" }}
              onClick={() => setShowProfileMenu((p) => !p)}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="8" r="4"/>
                <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/>
              </svg>
            </div>
            {showProfileMenu && (
              <div className="profile-dropdown">
                <button
                  className="profile-dropdown-item"
                  onClick={() => {
                    setShowProfileMenu(false);
                    setIsLoggedIn(false);
                    setCurrentView("scans");
                  }}
                >
                  Log out
                </button>
              </div>
            )}
          </div>
          <div
            className="hamburger"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
          >
            <span></span>
            <span></span>
            <span></span>
          </div>
        </div>
      </nav>

      <div className="main-content-wrapper">
        {currentView !== "results" && (
          <div className={`main-scrollbar ${scrollbarVisible ? "visible" : ""}`}>
            <div className="main-scrollbar-thumb" style={{ top: thumbStyle.top, height: thumbStyle.height }} />
          </div>
        )}
        <main ref={mainContentRef} className={`main-content${currentView === "results" ? " results-view" : ""}`}>
        {currentView === "scans" && (
          <LibraryPage
            patients={libraryPatients}
            onSelectPatient={handleSelectPatient}
            onNewScan={handleNewScan}
            onDeletePatients={handleDeletePatients}
          />
        )}

        {currentView === "upload" && (
          <NewScanPage onComplete={handleScanComplete} />
        )}

        {currentView === "results" && (
          <ReportPage
            selectedPatient={selectedPatient}
            patientName={scanFormData.patientName || ""}
            patientAge={scanFormData.patientAge || ""}
            bodyRegion={scanFormData.bodyRegion || "Upper Extremity"}
            otherBodyRegion={scanFormData.otherBodyRegion || ""}
            predictions={scanFormData.results || []}
            uploadedFiles={scanFormData.uploadedFiles || []}
            notes={scanFormData.notes || ""}
            onNewScan={handleNewScan}
            onBackToLibrary={handleBackToLibrary}
            onRegionDecision={handleRegionDecision}
            onAnnotatedImageReady={!selectedPatient ? handleAnnotatedImageReady : undefined}
          />
        )}
      </main>
      </div>

      <div className={`history-sidebar ${showHistory ? "open" : ""}`}>
        <div className="history-header">
          <h3 className="history-title">Session History</h3>
          <span className="history-count">{sessionHistory.length}</span>
        </div>

        <div className="history-list">
          {sessionHistory.map((item) => (
            <div key={item.id} className="history-item">
              <div
                className="history-thumbnail"
                style={{ background: item.thumbnail }}
              >
                {"\uD83E\uDDB4"}
              </div>
              <div className="history-info">
                <div className="history-patient">{item.patientName}</div>
                <div className="history-timestamp">{item.timestamp}</div>
                <span
                  className={`history-result ${item.result.toLowerCase()}`}
                >
                  {item.result.toUpperCase()}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <footer className="disclaimer">
        <p className="disclaimer-text">
          FractureScan AI is intended for use by qualified medical
          professionals only. AI-generated results must be reviewed and
          validated by a licensed clinician before informing any clinical
          decision. This system does not replace professional medical
          judgement.
        </p>
      </footer>
    </div>
  );
};

export default FractureScanAI;
