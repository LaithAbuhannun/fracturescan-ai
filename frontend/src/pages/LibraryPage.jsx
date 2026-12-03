import React, { useState } from "react";

const isNumericQuery = (q) => /^\d+$/.test(q.trim());

const scorePatient = (patient, query) => {
  const q = query.toLowerCase().trim();
  if (!q) return null;
  if (isNumericQuery(q)) {
    const targetAge = parseInt(q, 10);
    const diff = Math.abs(patient.age - targetAge);
    return { isAge: true, diff };
  }
  let score = 0;
  const name = patient.name.toLowerCase();
  const location = (patient.location || "").toLowerCase();
  const bodyRegion = (patient.bodyRegion || "").toLowerCase();
  if (name === q) score += 10;
  else if (name.startsWith(q)) score += 6;
  else if (name.includes(q)) score += 4;
  for (const part of name.split(" ")) {
    if (part === q) score += 5;
    else if (part.startsWith(q)) score += 3;
  }
  if (location === q) score += 9;
  else if (location.startsWith(q)) score += 5;
  else if (location.includes(q)) score += 3;
  if (bodyRegion === q) score += 7;
  else if (bodyRegion.startsWith(q)) score += 4;
  else if (bodyRegion.includes(q)) score += 2;
  return { isAge: false, score };
};

const LibraryPage = ({ patients, onSelectPatient, onNewScan, onDeletePatients }) => {
  const [scanSortBy, setScanSortBy] = useState("name");
  const [scanSortDir, setScanSortDir] = useState("desc");
  const [scanSearch, setScanSearch] = useState("");
  const [viewMode, setViewMode] = useState("grid");
  const [editMode, setEditMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [showConfirmDelete, setShowConfirmDelete] = useState(false);

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handleEditToggle = () => {
    setEditMode((e) => !e);
    setSelectedIds(new Set());
  };

  const handleDeleteConfirm = () => {
    onDeletePatients([...selectedIds]);
    setSelectedIds(new Set());
    setShowConfirmDelete(false);
    setEditMode(false);
  };

  const q = scanSearch.trim();
  let displayed;
  if (q) {
    const scored = patients.map((p) => ({
      patient: p,
      result: scorePatient(p, q),
    }));
    if (isNumericQuery(q)) {
      scored.sort((a, b) => a.result.diff - b.result.diff);
      displayed = scored.map((x) => x.patient);
    } else {
      const matches = scored.filter((x) => x.result.score > 0);
      matches.sort((a, b) => b.result.score - a.result.score);
      displayed = matches.map((x) => x.patient);
    }
  } else {
    displayed = [...patients].sort((a, b) => {
      let cmp = 0;
      if (scanSortBy === "name") cmp = a.name.localeCompare(b.name);
      if (scanSortBy === "age") cmp = a.age - b.age;
      if (scanSortBy === "recent")
        cmp = new Date(a.timestamp) - new Date(b.timestamp);
      return scanSortDir === "asc" ? cmp : -cmp;
    });
  }

  return (
    <div className="scans-page">
      <div className="scans-header">
        <h2 className="scans-title">Patient Scans</h2>
        <p className="scans-subtitle">
          {scanSearch.trim() ? displayed.length : patients.length} records
        </p>
        <div className="scans-controls">
          <div className="scans-sort">
            <label className="sort-label">Sort by</label>
            <select
              className="sort-select"
              value={scanSortBy}
              onChange={(e) => setScanSortBy(e.target.value)}
              disabled={!!scanSearch.trim()}
            >
              <option value="name">Name</option>
              <option value="age">Age</option>
              <option value="recent">Recent</option>
            </select>
            <button
              className="sort-dir-btn"
              onClick={() =>
                setScanSortDir((d) => (d === "asc" ? "desc" : "asc"))
              }
              title={scanSortDir === "asc" ? "Ascending" : "Descending"}
              disabled={!!scanSearch.trim()}
            >
              {scanSortDir === "asc" ? "\u2191" : "\u2193"}
            </button>
          </div>
          <input
            className="search-input"
            type="text"
            placeholder="Search by name, age or area..."
            value={scanSearch}
            onChange={(e) => setScanSearch(e.target.value)}
          />
          <div style={{ display: "flex", alignItems: "center", gap: "10px", marginLeft: "auto" }}>
            {editMode && (
              <button
                className="delete-selected-button"
                disabled={selectedIds.size === 0}
                onClick={() => setShowConfirmDelete(true)}
              >
                Delete{selectedIds.size > 0 ? ` (${selectedIds.size})` : ""}
              </button>
            )}
            <button
              className={`edit-library-button${editMode ? " active" : ""}`}
              onClick={handleEditToggle}
            >
              {editMode ? "Done" : "Edit"}
            </button>
            <div
              className="view-toggle"
              onClick={() => setViewMode((v) => (v === "grid" ? "list" : "grid"))}
            >
              <div
                className={`view-toggle-btn ${viewMode === "grid" ? "active" : ""}`}
              >
                <svg viewBox="0 0 16 16" fill="currentColor">
                  <rect x="1" y="1" width="6" height="6" rx="1" />
                  <rect x="9" y="1" width="6" height="6" rx="1" />
                  <rect x="1" y="9" width="6" height="6" rx="1" />
                  <rect x="9" y="9" width="6" height="6" rx="1" />
                </svg>
              </div>
              <div
                className={`view-toggle-btn ${viewMode === "list" ? "active" : ""}`}
              >
                <svg viewBox="0 0 16 16" fill="currentColor">
                  <rect x="1" y="1.5" width="14" height="3" rx="1" />
                  <rect x="1" y="6.5" width="14" height="3" rx="1" />
                  <rect x="1" y="11.5" width="14" height="3" rx="1" />
                </svg>
              </div>
            </div>
            <button
              className="new-scan-button scans-new-scan"
              onClick={onNewScan}
            >
              New Scan +
            </button>
          </div>
        </div>
      </div>

      {patients.length === 0 ? (
        <div className="scans-empty">
          <p className="scans-no-results">No scans in the library yet. Run a new scan to get started.</p>
        </div>
      ) : displayed.length === 0 && scanSearch.trim() ? (
        <p className="scans-no-results">No results found for "{scanSearch}"</p>
      ) : viewMode === "grid" ? (
        <div className="scans-grid">
          {displayed.map((patient) => (
            <div
              key={patient.id}
              className={`scan-card${editMode && selectedIds.has(patient.id) ? " selected" : ""}`}
              onClick={() => editMode ? toggleSelect(patient.id) : onSelectPatient(patient)}
            >
              {editMode && (
                <div className="scan-card-checkbox">
                  <input
                    type="checkbox"
                    checked={selectedIds.has(patient.id)}
                    onChange={() => toggleSelect(patient.id)}
                    onClick={(e) => e.stopPropagation()}
                  />
                </div>
              )}
              <div className="scan-card-image">
                <img src={patient.image} alt={`${patient.name} X-ray`} />
                <span
                  className={`scan-result-badge ${patient.result.toLowerCase()}`}
                >
                  {patient.result.toUpperCase()}
                </span>
              </div>
              <div className="scan-card-body">
                <div className="scan-card-name">{patient.name}</div>
                <div className="scan-card-location">{patient.location}</div>
                <div className="scan-card-meta">
                  <span>Age {patient.age}</span>
                  <span className="scan-card-date">
                    {new Date(patient.timestamp).toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="scans-list">
          {displayed.map((patient) => (
            <div
              key={patient.id}
              className={`scan-list-item${editMode && selectedIds.has(patient.id) ? " selected" : ""}`}
              onClick={() => editMode ? toggleSelect(patient.id) : onSelectPatient(patient)}
            >
              {editMode && (
                <input
                  type="checkbox"
                  className="scan-list-checkbox"
                  checked={selectedIds.has(patient.id)}
                  onChange={() => toggleSelect(patient.id)}
                  onClick={(e) => e.stopPropagation()}
                />
              )}
              <img
                className="scan-list-thumb"
                src={patient.image}
                alt={`${patient.name} X-ray`}
              />
              <div className="scan-list-info">
                <div className="scan-list-name">{patient.name}</div>
                <div className="scan-list-location">{patient.location}</div>
              </div>
              <div className="scan-list-meta">
                <span className="scan-list-age">Age {patient.age}</span>
                <span className="scan-list-date">
                  {new Date(patient.timestamp).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </span>
                <span
                  className={`scan-list-badge ${patient.result.toLowerCase()}`}
                >
                  {patient.result.toUpperCase()}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
      {showConfirmDelete && (
        <div className="modal-overlay" onClick={() => setShowConfirmDelete(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Confirm Deletion</h3>
            <p className="modal-description">
              Are you sure you want to delete {selectedIds.size} scan{selectedIds.size !== 1 ? "s" : ""}? This cannot be undone.
            </p>
            <div className="modal-buttons">
              <button
                className="modal-button modal-button-cancel"
                onClick={() => setShowConfirmDelete(false)}
              >
                Cancel
              </button>
              <button
                className="modal-button modal-button-delete"
                onClick={handleDeleteConfirm}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default LibraryPage;
