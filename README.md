# Pavilion Bio-Sense — Futuristic 3D Booth Vitals Visualization & Flutter Controller

Real-time contactless biometric simulation tailored to your exhibition booth (three matte-obsidian demo podium tables with recessed widescreen displays behind them, side display bay, white bar stools, ceiling track spotlights, and dark grid floor).

## Live Deployed Links (HTTPS — GitHub Pages)

- **3D Booth Visualizer (Open on Laptop / 55" TV):** https://kingxxxcode.github.io/pavilion-bio-sense/
- **Flutter Web Presenter Controller (Open on Phone Browser — Manual Map + Live Camera AI):** https://kingxxxcode.github.io/pavilion-bio-sense/controller/
- **GitHub Repository:** https://github.com/KingxXxCode/pavilion-bio-sense

## Architecture

1. **`web-visualizer/` (Laptop / Big Display — Three.js + GLSL + MQTT over WSS)**
   - Faithful futuristic 3D digital twin of your exhibition booth:
     - **3 Modular Wall Bays** with recessed 16:9 screens displaying **live animated telemetry**:
       - **Bay 1 (Left):** Real-time sweeping ECG & respiration oscilloscope over luminous sapphire wave ribbons.
       - **Bay 2 (Center):** Top-down spatial booth radar, active occupancy hero counter, and mean BPM/RPM.
       - **Bay 3 (Right):** Live harmonic cardiac & respiratory frequency spectrum bars.
     - **3 Matte-Black Monolith Demo Tables** with center seam reveal, cyan under-lip architectural LEDs, dual dark-glass riser panels, and a **Center Bio-Radar Sensor Array Pod** projecting curved sensing beams and floor radar ripples.
     - **Left Side Bay** with live status screen, open console table, swivel bar stools, and corner architectural doorway light slit.
   - **Particle Humanoids (Custom GLSL Shaders):**
     - ~3,900 animated particles per detected visitor with anatomically positioned **crimson beating cardiac core** (biphasic S1/S2 lub-dub pulse at `heartRate / 60` Hz + traveling arterial chest wave) and **emerald-mint breathing ribcage & dual lungs** (asymmetric 40/60 inhale-exhale expansion + rising thoracic breath rings at `respirationRate / 60` Hz).
   - **Floating 3D Vitals Callouts:** Projected over each person with real-time BPM, RPM, state badge, and dual mini ECG + breath sparkline.

2. **`flutter-controller/` (Presenter Phone — Manual Floor Map + Camera AI Detection + MQTT)**
   - **Manual Map Mode:** Interactive 2D floor plan matching the exact booth layout (Bay 1–3 tables at top, Side Bay on left).
     - Tap anywhere empty on the floor to add a visitor.
     - Drag visitor tokens in real time to move their 3D hologram smoothly across the booth.
     - Adjust **Heart Rate (45–175 bpm)** and **Respiration Rate (6–38 rpm)** via sliders or 1-tap presets (`Calm`, `Normal`, `Active`, `Elevated`).
     - Trigger instant demo scenarios (`Solo Bay 1`, `2 Visitors`, `Busy Booth (4)`, `Stress Compare`) and switch the **laptop's 3D camera angle** remotely from your phone.
     - Toggle **Organic Drift** so vitals naturally fluctuate by ±1–2 bpm and ±0.5 rpm while you speak.
   - **Camera Detect Mode:** Live camera feed using on-device **Google ML Kit** (`Face / Head Lock` multi-person tracking with persistent IDs, or `Full Body / Motion` multi-object tracking) that detects people in the booth, estimates their booth `(x, y)` coordinates, synthesizes distinct realistic HR/RR vitals, draws futuristic HUD brackets on screen, and broadcasts live over MQTT.

---

## Quick Start for Presentation Day

### 1. Shared Public MQTT Connection (Pre-Configured)
Both apps connect out of the box to the same firewall-friendly WebSocket broker & channel:
- **Broker:** `wss://broker.emqx.io:8084/mqtt` (fallback preset: `wss://broker.hivemq.com:8884/mqtt`)
- **Default Room Channel:** `qu-pavilion-2026`
- **Topic:** `booth/vitals/live/qu-pavilion-2026`

> Tip: Change the Room Channel ID in Settings on both apps to any unique string before going live so nobody else on the public broker can publish to your topic.

### 2. Launch the 3D Web Visualizer (Laptop)
```bash
cd web-visualizer
npm install
npm run dev
```
Open `http://localhost:5173` in Chrome/Edge on your presentation laptop (drag to the booth's 55" TV and press **`F`** for fullscreen!).

**Keyboard Shortcuts on Laptop:**
- `F` — Toggle Fullscreen
- `H` — Cinema Mode (hide all HUD chrome for pure 3D display)
- `S` — Open MQTT & Visual Settings drawer
- `1`–`5` — Camera views (`Hero`, `Auto Orbit`, `Screens`, `Side Bay`, `Radar Top`)

> **Standby Fail-Safe:** Until the Flutter controller publishes its first MQTT message, the visualizer runs a gentle local Standby Simulation so the display is never blank. The moment your phone publishes, it switches seamlessly to **Live MQTT**.

### 3. Run or Install the Flutter Controller (Phone)
- **Install built Android APK** (copy to your Android phone and open):
  `flutter-controller/build/app/outputs/flutter-apk/app-release.apk`
- **Or run directly via USB debugging:**
  ```bash
  cd flutter-controller
  flutter run
  ```

---

## MQTT JSON Payload Format
```json
{
  "version": 1,
  "timestamp": 1796390888092,
  "mode": "manual",
  "cameraPreset": "hero",
  "booth": { "widthMeters": 8.8, "depthMeters": 5.8 },
  "count": 2,
  "people": [
    {
      "id": "p1",
      "label": "Subject 01",
      "x": 0.25,
      "y": 0.36,
      "heartRate": 74,
      "respirationRate": 15,
      "confidence": 0.96,
      "state": "nominal"
    }
  ]
}
```
