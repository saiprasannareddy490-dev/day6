const choices = ["rock", "paper", "scissors"];
const HOLD_DURATION_MS = 900;
const RELEASE_DURATION_MS = 650;
const VISION_MODULE_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
const VISION_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const HAND_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const video = document.querySelector("#camera-video");
const cameraFrame = document.querySelector("#camera-frame");
const cameraPlaceholder = document.querySelector("#camera-placeholder");
const cameraIndicator = document.querySelector("#camera-indicator");
const playerChoiceDisplay = document.querySelector("#player-choice");
const computerChoiceDisplay = document.querySelector("#computer-choice");
const computerMoveDisplay = document.querySelector("#computer-move");
const opponentDisplay = document.querySelector("#opponent-display");
const resultMessage = document.querySelector("#result-message");
const statusText = document.querySelector("#status-text");
const statusPulse = document.querySelector("#status-pulse");
const holdProgress = document.querySelector("#hold-progress");
const playerScoreDisplay = document.querySelector("#player-score");
const computerScoreDisplay = document.querySelector("#computer-score");
const roundDisplay = document.querySelector("#round-number");
const startButton = document.querySelector("#start-camera");
const stopButton = document.querySelector("#stop-camera");
const resetButton = document.querySelector("#reset-button");

let playerScore = 0;
let computerScore = 0;
let round = 0;
let handLandmarker;
let cameraStream;
let animationFrame;
let previousVideoTime = -1;
let candidateGesture;
let candidateSince = 0;
let roundLocked = false;
let releaseSince = 0;
let roundTimer;

function setStatus(message, isError = false) {
  statusText.textContent = message;
  statusPulse.classList.toggle("is-error", isError);
}

function getOutcome(player, computer) {
  if (player === computer) return "draw";
  if (
    (player === "rock" && computer === "scissors") ||
    (player === "paper" && computer === "rock") ||
    (player === "scissors" && computer === "paper")
  ) {
    return "win";
  }
  return "loss";
}

function getGesture(landmarks) {
  const extended = [
    [8, 6],
    [12, 10],
    [16, 14],
    [20, 18],
  ].map(([tip, joint]) => landmarks[tip].y < landmarks[joint].y - 0.02);

  if (extended.every((finger) => !finger)) return "rock";
  if (extended.every(Boolean)) return "paper";
  if (extended[0] && extended[1] && !extended[2] && !extended[3]) {
    return "scissors";
  }
  return null;
}

function playRound(playerChoice) {
  const computerChoice = choices[Math.floor(Math.random() * choices.length)];
  const outcome = getOutcome(playerChoice, computerChoice);

  round += 1;
  playerChoiceDisplay.textContent = playerChoice.toUpperCase();
  computerChoiceDisplay.textContent = computerChoice.toUpperCase();
  computerMoveDisplay.textContent = computerChoice.toUpperCase();
  opponentDisplay.classList.add("has-choice");
  resultMessage.className = "result-message";
  resultMessage.textContent = "Rock, paper, scissors...";
  cameraFrame.classList.remove("is-revealing");
  opponentDisplay.classList.remove("is-revealing");
  void opponentDisplay.offsetWidth;
  cameraFrame.classList.add("is-revealing");
  opponentDisplay.classList.add("is-revealing");

  window.clearTimeout(roundTimer);
  roundTimer = window.setTimeout(() => {
    if (outcome === "win") {
      playerScore += 1;
      resultMessage.textContent = "You win this round!";
      resultMessage.classList.add("is-win");
    } else if (outcome === "loss") {
      computerScore += 1;
      resultMessage.textContent = "Computer wins this round!";
      resultMessage.classList.add("is-loss");
    } else {
      resultMessage.textContent = "It's a draw!";
      resultMessage.classList.add("is-draw");
    }

    playerScoreDisplay.textContent = String(playerScore);
    computerScoreDisplay.textContent = String(computerScore);
    roundDisplay.textContent = String(round).padStart(2, "0");
    setStatus("Round complete. Remove your hand to play again.");
  }, 650);
}

function processGesture(gesture, now) {
  if (roundLocked) {
    if (!gesture) {
      if (!releaseSince) releaseSince = now;
      if (now - releaseSince >= RELEASE_DURATION_MS) {
        roundLocked = false;
        candidateGesture = null;
        candidateSince = 0;
        releaseSince = 0;
        holdProgress.style.width = "0%";
        playerChoiceDisplay.textContent = "WAITING";
        setStatus("Show a fist, open palm, or two fingers.");
      }
    } else {
      releaseSince = 0;
    }
    return;
  }

  if (!gesture) {
    candidateGesture = null;
    candidateSince = 0;
    holdProgress.style.width = "0%";
    playerChoiceDisplay.textContent = "WAITING";
    setStatus("Show a fist, open palm, or two fingers.");
    return;
  }

  if (gesture !== candidateGesture) {
    candidateGesture = gesture;
    candidateSince = now;
  }

  playerChoiceDisplay.textContent = gesture.toUpperCase();
  const progress = Math.min((now - candidateSince) / HOLD_DURATION_MS, 1);
  holdProgress.style.width = `${progress * 100}%`;
  setStatus(`Hold ${gesture} steady to play...`);

  if (progress >= 1) {
    roundLocked = true;
    releaseSince = 0;
    playRound(gesture);
  }
}

function detectFrame() {
  if (!handLandmarker || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
    animationFrame = window.requestAnimationFrame(detectFrame);
    return;
  }

  if (video.currentTime !== previousVideoTime) {
    previousVideoTime = video.currentTime;
    try {
      const now = performance.now();
      const result = handLandmarker.detectForVideo(video, now);
      const landmarks = result.landmarks[0];
      processGesture(landmarks ? getGesture(landmarks) : null, now);
    } catch (error) {
      console.error("Hand recognition failed:", error);
      stopCamera();
      setStatus("Hand tracking stopped unexpectedly. Enable the camera to try again.", true);
      return;
    }
  }

  animationFrame = window.requestAnimationFrame(detectFrame);
}

async function createHandLandmarker() {
  const vision = await import(VISION_MODULE_URL);
  const files = await vision.FilesetResolver.forVisionTasks(VISION_WASM_URL);
  const options = {
    baseOptions: { modelAssetPath: HAND_MODEL_URL, delegate: "GPU" },
    runningMode: "VIDEO",
    numHands: 1,
    minHandDetectionConfidence: 0.6,
    minHandPresenceConfidence: 0.6,
    minTrackingConfidence: 0.6,
  };

  try {
    return await vision.HandLandmarker.createFromOptions(files, options);
  } catch {
    options.baseOptions.delegate = "CPU";
    return vision.HandLandmarker.createFromOptions(files, options);
  }
}

function getCameraError(error) {
  if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") {
    return "Camera permission was denied. Allow camera access in your browser and try again.";
  }
  if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
    return "No camera was found. Connect a camera and try again.";
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    return "Camera access requires localhost or HTTPS. Open this page using a local server.";
  }
  return "Could not start the camera or hand tracker. Check your connection and camera, then try again.";
}

async function startCamera() {
  startButton.disabled = true;
  startButton.textContent = "STARTING...";
  setStatus("Requesting camera access...");

  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Camera access requires localhost or HTTPS.");
    }

    cameraStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
    });
    video.srcObject = cameraStream;
    await video.play();

    setStatus("Loading hand recognition...");
    handLandmarker = await createHandLandmarker();
    cameraPlaceholder.hidden = true;
    video.classList.add("is-visible");
    cameraFrame.classList.add("camera-active");
    cameraIndicator.textContent = "CAMERA ON";
    cameraIndicator.classList.add("is-on");
    statusPulse.classList.add("is-on");
    stopButton.disabled = false;
    startButton.textContent = "CAMERA ENABLED";
    setStatus("Show a fist, open palm, or two fingers.");
    animationFrame = window.requestAnimationFrame(detectFrame);
  } catch (error) {
    cameraStream?.getTracks().forEach((track) => track.stop());
    cameraStream = null;
    video.srcObject = null;
    startButton.disabled = false;
    startButton.textContent = "ENABLE CAMERA";
    setStatus(getCameraError(error), true);
  }
}

function stopCamera() {
  window.cancelAnimationFrame(animationFrame);
  window.clearTimeout(roundTimer);
  cameraStream?.getTracks().forEach((track) => track.stop());
  cameraStream = null;
  video.srcObject = null;
  video.classList.remove("is-visible");
  cameraPlaceholder.hidden = false;
  cameraFrame.classList.remove("camera-active", "is-revealing");
  cameraIndicator.textContent = "CAMERA OFF";
  cameraIndicator.classList.remove("is-on");
  statusPulse.classList.remove("is-on");
  handLandmarker?.close();
  handLandmarker = null;
  candidateGesture = null;
  candidateSince = 0;
  roundLocked = false;
  releaseSince = 0;
  previousVideoTime = -1;
  holdProgress.style.width = "0%";
  playerChoiceDisplay.textContent = "WAITING";
  startButton.disabled = false;
  startButton.textContent = "ENABLE CAMERA";
  stopButton.disabled = true;
  setStatus("Camera stopped. Enable it when you're ready to play.");
}

function resetGame() {
  window.clearTimeout(roundTimer);
  playerScore = 0;
  computerScore = 0;
  round = 0;
  playerScoreDisplay.textContent = "0";
  computerScoreDisplay.textContent = "0";
  roundDisplay.textContent = "01";
  playerChoiceDisplay.textContent = "WAITING";
  computerChoiceDisplay.textContent = "?";
  computerMoveDisplay.textContent = "WAITING";
  opponentDisplay.classList.remove("has-choice", "is-revealing");
  resultMessage.textContent = "Ready when you are";
  resultMessage.className = "result-message";
  holdProgress.style.width = "0%";
  candidateGesture = null;
  candidateSince = 0;
  roundLocked = false;
  releaseSince = 0;
  if (handLandmarker) {
    setStatus("Show a fist, open palm, or two fingers.");
  } else {
    setStatus("Enable your camera to start playing.");
  }
}

startButton.addEventListener("click", startCamera);
stopButton.addEventListener("click", stopCamera);
resetButton.addEventListener("click", resetGame);
