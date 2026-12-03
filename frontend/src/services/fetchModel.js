const API_URL = import.meta.env.VITE_API_URL;

const defaultHeaders = {
  'ngrok-skip-browser-warning': 'true',
};

export const fetchGeminiAnalysis = async (imageFile, { fractureDetected, box, confidence, notes, bodyRegion }) => {
  console.log('[Gemini] Starting analysis for:', imageFile.name, '| fracture:', fractureDetected, '| confidence:', confidence);

  const formData = new FormData();
  formData.append('file', imageFile);
  formData.append('fracture_detected', fractureDetected ? 'true' : 'false');
  formData.append('confidence', confidence ?? 0);
  formData.append('notes', notes ?? '');
  formData.append('body_region', bodyRegion ?? '');
  if (fractureDetected && box) {
    formData.append('x1', box.x1);
    formData.append('y1', box.y1);
    formData.append('x2', box.x2);
    formData.append('y2', box.y2);
  }

  const response = await fetch(`${API_URL}/gemini-analyze`, {
    method: 'POST',
    headers: defaultHeaders,
    body: formData,
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    const msg = errorData.detail || `Gemini analysis failed: ${response.status}`;
    console.error('[Gemini] API error:', msg);
    throw new Error(msg);
  }

  const result = await response.json();
  console.log('[Gemini] Result for', imageFile.name, ':', result);
  return result;
};

export const fetchPredict = async (imageFile) => {
  console.log('Sending image for prediction:', imageFile.name);
  try {
    const formData = new FormData();
    formData.append('file', imageFile);

    const response = await fetch(`${API_URL}/predict`, {
      method: 'POST',
      headers: defaultHeaders,
      body: formData,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.detail || `HTTP error! status: ${response.status}`);
    }

    console.log('Received prediction response for:', imageFile.name);
    console.log('Response data:', await response.clone().json());

    return await response.json();
  } catch (error) {
    console.error('Error fetching prediction:', error);
    throw error;
  }
};
