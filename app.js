// Scubacat Web Application - JavaScript Core Logic
import { FilesetResolver, HandLandmarker } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.8/vision_bundle.mjs";

// Global Variables
let handLandmarker = undefined;
let webcamRunning = false;
let lastVideoTime = -1;
let lastFrameTime = 0;

// DOM Elements
const video = document.getElementById("webcam");
const canvasElement = document.getElementById("canvasOverlay");
const canvasCtx = canvasElement.getContext("2d");
const catVideo = document.getElementById("catVideo");
const standbyScreen = document.getElementById("standbyScreen");
const playerStateText = document.getElementById("playerStateText");
const videoViewport = document.getElementById("videoViewport");
const cameraViewport = document.getElementById("cameraViewport");
const gestureStatusVal = document.getElementById("gestureStatusVal");
const fpsCounter = document.getElementById("fpsCounter");
const toggleWebcamBtn = document.getElementById("toggleWebcamBtn");

// Hand Skeleton Connections (MediaPipe index chart)
const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4], // Thumb
  [0, 5], [5, 6], [6, 7], [7, 8], // Index
  [5, 9], [9, 10], [10, 11], [11, 12], // Middle
  [9, 13], [13, 14], [14, 15], [15, 16], // Ring
  [13, 17], [17, 18], [18, 19], [19, 20], // Pinky
  [0, 17] // Palm base connection
];

// Initialize Background Water Bubbles
function createBubbles() {
  const container = document.getElementById("bubbleBg");
  if (!container) return;
  const bubbleCount = 20;
  for (let i = 0; i < bubbleCount; i++) {
    const bubble = document.createElement("div");
    bubble.classList.add("bubble");
    bubble.style.left = `${Math.random() * 100}vw`;
    const size = Math.random() * 25 + 8;
    bubble.style.width = `${size}px`;
    bubble.style.height = `${size}px`;
    bubble.style.animationDelay = `${Math.random() * 10}s`;
    bubble.style.animationDuration = `${Math.random() * 8 + 6}s`;
    container.appendChild(bubble);
  }
}

// Log utility
function logEvent(message, type = "default") {
  const logConsole = document.getElementById("logConsole");
  if (!logConsole) return;
  
  const entry = document.createElement("div");
  entry.classList.add("log-entry", type);
  
  const timeSpan = document.createElement("span");
  timeSpan.classList.add("log-time");
  const now = new Date();
  timeSpan.textContent = `[${now.toTimeString().split(" ")[0]}]`;
  
  const msgSpan = document.createElement("span");
  msgSpan.classList.add("log-msg");
  msgSpan.textContent = message;
  
  entry.appendChild(timeSpan);
  entry.appendChild(msgSpan);
  logConsole.appendChild(entry);
  logConsole.scrollTop = logConsole.scrollHeight;
}

// Initialize MediaPipe model
async function initializeModel() {
  try {
    logEvent("Iniciando Fileset Resolver de MediaPipe...", "system");
    const vision = await FilesetResolver.forVisionTasks(
      "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.8/wasm"
    );
    
    logEvent("Descargando modelo Hand Landmarker (float16)...", "system");
    handLandmarker = await HandLandmarker.createFromOptions(vision, {
      baseOptions: {
        modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
        delegate: "GPU"
      },
      runningMode: "VIDEO",
      numHands: 2
    });
    
    // Hide loading screen
    const loadingOverlay = document.getElementById("loadingOverlay");
    if (loadingOverlay) loadingOverlay.classList.add("fade-out");
    
    // Update status badge
    document.getElementById("modelStatusVal").innerHTML = '<span class="badge active"></span> Listo';
    logEvent("Modelo AI cargado. ¡Sistema listo!", "system");
  } catch (err) {
    console.error("Error loading MediaPipe Hand Landmarker:", err);
    logEvent(`Error al cargar el modelo AI: ${err.message}. Verifica tu conexión de red.`, "palm");
    
    // Update loading screen text on failure
    const loadingText = document.querySelector(".loading-text");
    if (loadingText) {
      loadingText.textContent = "Error al descargar el modelo AI. Revisa la consola.";
      loadingText.style.color = "var(--color-danger)";
    }
  }
}

// Enable/Disable webcam
async function toggleWebcam() {
  if (!handLandmarker) {
    logEvent("Espera a que el modelo AI cargue por completo.", "system");
    return;
  }
  
  if (webcamRunning) {
    // Disable camera
    webcamRunning = false;
    const stream = video.srcObject;
    if (stream) {
      const tracks = stream.getTracks();
      tracks.forEach(track => track.stop());
    }
    video.srcObject = null;
    document.getElementById("cameraStatusVal").innerHTML = '<span class="badge inactive"></span> Apagada';
    toggleWebcamBtn.textContent = "📷 Encender Cámara";
    toggleWebcamBtn.style.borderColor = "var(--border-color)";
    logEvent("Cámara web desactivada.", "system");
    
    // Clear overlay
    canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
    fpsCounter.textContent = "-- FPS";
    return;
  }
  
  // Enable camera
  try {
    logEvent("Solicitando permiso de cámara...", "system");
    const constraints = {
      video: { width: 640, height: 480, facingMode: "user" }
    };
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    video.srcObject = stream;
    video.addEventListener("loadeddata", predictWebcam);
    webcamRunning = true;
    document.getElementById("cameraStatusVal").innerHTML = '<span class="badge active"></span> Activa';
    toggleWebcamBtn.textContent = "📷 Apagar Cámara";
    toggleWebcamBtn.style.borderColor = "var(--accent-blue)";
    logEvent("Cámara web iniciada con éxito.", "system");
  } catch (err) {
    console.error("Camera access failed:", err);
    logEvent(`Error al abrir la cámara: ${err.message}`, "palm");
    document.getElementById("cameraStatusVal").innerHTML = '<span class="badge inactive"></span> Error de acceso';
  }
}

// Distance helper
function getDistance2D(p1, p2) {
  return Math.sqrt(Math.pow(p1.x - p2.x, 2) + Math.pow(p1.y - p2.y, 2));
}

// Verification functions matching python codebase logic
function isFistGesture(landmarks) {
  const tips = [8, 12, 16, 20];
  const wrist = landmarks[0];
  // Verify that all tips are close to the wrist (threshold of 0.23 in normalized coordinate scale)
  return tips.every(tipIdx => getDistance2D(landmarks[tipIdx], wrist) < 0.23);
}

function isOpenPalmGesture(landmarks) {
  // Check tips versus bases for Index, Middle, Ring and Pinky fingers
  // In Mediapipe, y axis goes from 0 (top) to 1 (bottom).
  // So tips (8, 12, 16, 20) are above knuckles (6, 10, 14, 18) when tip.y < knuckle.y
  const fingerPairs = [[8, 6], [12, 10], [16, 14], [20, 18]];
  return fingerPairs.every(([tip, base]) => landmarks[tip].y < landmarks[base].y);
}

// Perform frame predictions
async function predictWebcam() {
  if (!webcamRunning) return;
  
  if (canvasElement.width !== video.videoWidth) {
    canvasElement.width = video.videoWidth;
    canvasElement.height = video.videoHeight;
  }
  
  if (video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    
    // Process frames
    const startTimeMs = performance.now();
    const results = handLandmarker.detectForVideo(video, startTimeMs);
    
    // Clear canvas
    canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);
    
    let fistDetected = false;
    let palmDetected = false;
    
    if (results.landmarks && results.landmarks.length > 0) {
      for (const landmarks of results.landmarks) {
        // Draw custom skeleton overlay
        drawHandOverlay(landmarks);
        
        // Analyze gestures
        if (isFistGesture(landmarks)) {
          fistDetected = true;
        } else if (isOpenPalmGesture(landmarks)) {
          palmDetected = true;
        }
      }
    }
    
    // Update player and UI based on detection
    handleGestureAction(fistDetected, palmDetected);
    
    // Calculate FPS
    const currentFrameTime = performance.now();
    if (lastFrameTime > 0) {
      const fps = Math.round(1000 / (currentFrameTime - lastFrameTime));
      fpsCounter.textContent = `${fps} FPS`;
    }
    lastFrameTime = currentFrameTime;
  }
  
  // Call next animation frame
  if (webcamRunning) {
    window.requestAnimationFrame(predictWebcam);
  }
}

// Draw skeleton joints and bones with high-tech glowing look
function drawHandOverlay(landmarks) {
  // Draw lines
  canvasCtx.strokeStyle = "rgba(0, 187, 249, 0.7)";
  canvasCtx.lineWidth = 4;
  for (const [start, end] of CONNECTIONS) {
    const p1 = landmarks[start];
    const p2 = landmarks[end];
    canvasCtx.beginPath();
    canvasCtx.moveTo(p1.x * canvasElement.width, p1.y * canvasElement.height);
    canvasCtx.lineTo(p2.x * canvasElement.width, p2.y * canvasElement.height);
    canvasCtx.stroke();
  }
  
  // Draw joint dots
  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i];
    canvasCtx.fillStyle = "rgba(0, 245, 212, 1)";
    canvasCtx.beginPath();
    canvasCtx.arc(lm.x * canvasElement.width, lm.y * canvasElement.height, 5, 0, 2 * Math.PI);
    canvasCtx.fill();
    
    // Outer glowing ring
    canvasCtx.strokeStyle = "rgba(0, 245, 212, 0.4)";
    canvasCtx.lineWidth = 5;
    canvasCtx.stroke();
  }
}

// Handle video execution states based on hand triggers
let videoPlaying = false;

function handleGestureAction(isFist, isPalm) {
  if (isFist) {
    gestureStatusVal.innerHTML = '<span style="color: var(--color-success); font-weight: 600;">✊ Puño (Play)</span>';
    
    if (!videoPlaying) {
      videoPlaying = true;
      catVideo.currentTime = 0;
      catVideo.play()
        .then(() => {
          standbyScreen.classList.add("hidden");
          playerStateText.textContent = "Reproduciendo";
          playerStateText.style.color = "var(--color-success)";
          
          videoViewport.classList.add("play-glow");
          videoViewport.classList.remove("stop-glow");
          cameraViewport.classList.add("play-glow");
          cameraViewport.classList.remove("stop-glow");
          
          logEvent("¡Puño detectado! Gato ON (Play) 🐠", "fist");
        })
        .catch(err => {
          console.error("Video play error:", err);
          logEvent(`Error al reproducir el video: ${err.message}`, "palm");
        });
    }
  } else if (isPalm) {
    gestureStatusVal.innerHTML = '<span style="color: var(--color-danger); font-weight: 600;">✋ Palma (Stop)</span>';
    
    if (videoPlaying) {
      videoPlaying = false;
      catVideo.pause();
      catVideo.currentTime = 0;
      
      standbyScreen.classList.remove("hidden");
      playerStateText.textContent = "Apagado";
      playerStateText.style.color = "var(--text-muted)";
      
      videoViewport.classList.remove("play-glow");
      videoViewport.classList.add("stop-glow");
      cameraViewport.classList.remove("play-glow");
      cameraViewport.classList.add("stop-glow");
      
      logEvent("Palma abierta detectada. Gato OFF (Stop) 🛑", "palm");
    }
  } else {
    gestureStatusVal.textContent = "Ninguno";
    videoViewport.classList.remove("play-glow", "stop-glow");
    cameraViewport.classList.remove("play-glow", "stop-glow");
  }
}

// Simulation Listeners (Buttons for offline testing)
document.getElementById("simFistBtn").addEventListener("click", () => {
  logEvent("[Simulación] Enviando señal de Puño (✊)", "system");
  handleGestureAction(true, false);
  setTimeout(() => handleGestureAction(false, false), 1500);
});

document.getElementById("simPalmBtn").addEventListener("click", () => {
  logEvent("[Simulación] Enviando señal de Palma (✋)", "system");
  handleGestureAction(false, true);
  setTimeout(() => handleGestureAction(false, false), 1500);
});

// Clear log panel
document.getElementById("clearLogsBtn").addEventListener("click", () => {
  const logConsole = document.getElementById("logConsole");
  if (logConsole) {
    logConsole.innerHTML = "";
    logEvent("Consola de registro vaciada.", "system");
  }
});

// Event Listeners initialization
toggleWebcamBtn.addEventListener("click", toggleWebcam);

// Start bubble generators and loading models
createBubbles();
initializeModel();
