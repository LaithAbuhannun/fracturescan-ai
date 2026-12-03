const API_URL = import.meta.env.VITE_API_URL;

const headers = { "ngrok-skip-browser-warning": "true" };

function fileToB64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export async function saveReport({ patient, uploadedFiles, annotatedB64s }) {
  const files = Array.from(uploadedFiles);
  const imageB64s = await Promise.all(files.map(fileToB64));
  const safAnnotatedB64s = annotatedB64s ?? new Array(files.length).fill("");

  await fetch(`${API_URL}/reports`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      id: patient.id,
      name: patient.name,
      age: String(patient.age),
      location: patient.location,
      bodyRegion: patient.bodyRegion,
      result: patient.result,
      classification: patient.classification,
      confidence: patient.confidence,
      timestamp: patient.timestamp,
      notes: patient.notes,
      predictions: patient.predictions ?? [],
      fileNames: files.map((f) => f.name),
      imageB64s,
      annotatedB64s: safAnnotatedB64s,
      regionMismatchDismissed: false,
    }),
  });
}

export async function loadReports() {
  const res = await fetch(`${API_URL}/reports`, { headers });
  if (!res.ok) return [];
  return res.json();
}

export async function patchAnnotatedImages(id, annotatedB64s) {
  await fetch(`${API_URL}/reports/${id}/annotated-images`, {
    method: "PATCH",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ annotatedB64s }),
  });
}

export async function patchReportLocation(id, location) {
  await fetch(`${API_URL}/reports/${id}/location`, {
    method: "PATCH",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ location }),
  });
}

export async function patchReportDismissed(id) {
  await fetch(`${API_URL}/reports/${id}/dismissed`, {
    method: "PATCH",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ regionMismatchDismissed: true }),
  });
}

export async function deleteReport(id) {
  await fetch(`${API_URL}/reports/${id}`, { method: "DELETE", headers });
}
