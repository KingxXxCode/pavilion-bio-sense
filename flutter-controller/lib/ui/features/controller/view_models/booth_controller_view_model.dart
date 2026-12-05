import 'dart:async';
import 'dart:math';

import 'package:flutter/foundation.dart';

import 'package:booth_vitals_controller/data/repositories/config_repository.dart';
import 'package:booth_vitals_controller/data/services/mqtt_publisher_service.dart';
import 'package:booth_vitals_controller/domain/models/booth_models.dart';

class BoothControllerViewModel extends ChangeNotifier {
  BoothControllerViewModel({
    required ConfigRepository configRepository,
    required MqttPublisherService mqttService,
  })  : _configRepository = configRepository,
        _mqttService = mqttService {
    _mqttService.onStatusChanged = (status, msg) {
      final wasConnected = _mqttStatus == MqttLinkStatus.connected;
      final switchedToP2p =
          !_mqttMessage.startsWith('P2P Direct') && msg.startsWith('P2P Direct');
      _mqttStatus = status;
      _mqttMessage = msg;
      notifyListeners();
      if ((!wasConnected && status == MqttLinkStatus.connected) ||
          switchedToP2p) {
        publishNow(force: true, reliable: true);
      }
    };
  }

  final ConfigRepository _configRepository;
  final MqttPublisherService _mqttService;
  final Random _rng = Random();

  MqttConfig _config = const MqttConfig();
  MqttConfig get config => _config;

  MqttLinkStatus _mqttStatus = MqttLinkStatus.disconnected;
  MqttLinkStatus get mqttStatus => _mqttStatus;

  String _mqttMessage = 'Connecting...';
  String get mqttMessage => _mqttMessage;

  ControlMode _mode = ControlMode.manual;
  ControlMode get mode => _mode;

  // Visitors in front of tables
  final List<BoothSubject> _manualSubjects = [
    const BoothSubject(
      id: 'p1',
      label: 'Subject 01',
      x: 0.25,
      y: 0.36,
      heartRate: 74,
      respirationRate: 15,
    ),
    const BoothSubject(
      id: 'p2',
      label: 'Subject 02',
      x: 0.64,
      y: 0.48,
      heartRate: 84,
      respirationRate: 17,
    ),
  ];
  List<BoothSubject> get manualSubjects => List.unmodifiable(_manualSubjects);

  String? _selectedSubjectId = 'p1';
  String? get selectedSubjectId => _selectedSubjectId;

  BoothSubject? get selectedSubject {
    for (final s in _manualSubjects) {
      if (s.id == _selectedSubjectId) return s;
    }
    return _manualSubjects.isNotEmpty ? _manualSubjects.first : null;
  }

  int _nextManualId = 3;

  // Presenters standing in corridor between rear screens and tables
  final List<BoothPresenter> _presenters = [
    const BoothPresenter(
      id: 'pres1',
      label: 'Presenter 01',
      x: 0.5,
      y: 0.5,
    ),
  ];
  List<BoothPresenter> get presenters => List.unmodifiable(_presenters);

  String? _selectedPresenterId = 'pres1';
  String? get selectedPresenterId => _selectedPresenterId;

  BoothPresenter? get selectedPresenter {
    for (final p in _presenters) {
      if (p.id == _selectedPresenterId) return p;
    }
    return _presenters.isNotEmpty ? _presenters.first : null;
  }

  int _nextPresenterId = 2;

  // Camera detection state
  List<BoothSubject> _cameraSubjects = const [];
  List<BoothSubject> get cameraSubjects => _cameraSubjects;

  List<DetectedBox> _detectedBoxes = const [];
  List<DetectedBox> get detectedBoxes => _detectedBoxes;

  CameraDetectorType _detectorType = CameraDetectorType.faces;
  CameraDetectorType get detectorType => _detectorType;

  VitalProfile _cameraVitalProfile = VitalProfile.mixed;
  VitalProfile get cameraVitalProfile => _cameraVitalProfile;

  bool _cameraBroadcastActive = true;
  bool get cameraBroadcastActive => _cameraBroadcastActive;

  bool _mirrorCameraX = false;
  bool get mirrorCameraX => _mirrorCameraX;

  // Shared presenter controls
  bool _naturalDriftEnabled = true;
  bool get naturalDriftEnabled => _naturalDriftEnabled;

  String _cameraPreset = 'hero';
  String get cameraPreset => _cameraPreset;

  String _screenMode = 'video';
  String get screenMode => _screenMode;

  bool _videoMuted = false;
  bool get videoMuted => _videoMuted;

  int _packetsSent = 0;
  int get packetsSent => _packetsSent;

  DateTime? _lastPublishTime;
  Timer? _heartbeatTimer;

  List<BoothSubject> get activeSubjects =>
      _mode == ControlMode.camera ? _cameraSubjects : _manualSubjects;

  Future<void> initialize() async {
    _config = await _configRepository.load();
    notifyListeners();
    await _mqttService.connect(_config);
    publishNow(force: true, reliable: true);

    _heartbeatTimer?.cancel();
    _heartbeatTimer = Timer.periodic(
      const Duration(milliseconds: 1100),
      (_) => _onHeartbeatTick(),
    );
  }

  Future<void> updateConfigAndReconnect(MqttConfig nextConfig) async {
    _config = nextConfig;
    await _configRepository.save(nextConfig);
    notifyListeners();
    await _mqttService.connect(nextConfig);
  }

  Future<void> reconnect() async {
    await _mqttService.connect(_config);
  }

  void setMode(ControlMode nextMode) {
    if (_mode == nextMode) return;
    _mode = nextMode;
    notifyListeners();
    publishNow(force: true, reliable: true);
  }

  void setCameraPreset(String preset) {
    _cameraPreset = preset;
    notifyListeners();
    publishNow(force: true, reliable: true);
  }

  void setScreenMode(String mode) {
    _screenMode = mode;
    notifyListeners();
    publishNow(force: true, reliable: true);
  }

  void toggleVideoMuted() {
    _videoMuted = !_videoMuted;
    notifyListeners();
    publishNow(force: true, reliable: true);
  }

  void toggleNaturalDrift(bool value) {
    _naturalDriftEnabled = value;
    notifyListeners();
  }

  // ---------------------------------------------------------------------------
  // PRESENTER CORRIDOR CONTROLS (STANDING BETWEEN SCREENS & TABLES)
  // ---------------------------------------------------------------------------
  void selectPresenter(String id) {
    _selectedPresenterId = id;
    notifyListeners();
  }

  void addPresenterAt(double x, double y) {
    final idx = _nextPresenterId++;
    final p = BoothPresenter(
      id: 'pres$idx',
      label: 'Presenter ${idx.toString().padLeft(2, '0')}',
      x: x.clamp(0.06, 0.94),
      y: y.clamp(0.12, 0.88),
    );
    _presenters.add(p);
    _selectedPresenterId = p.id;
    notifyListeners();
    publishNow(force: true, reliable: true);
  }

  void addPresenterAuto() {
    if (_presenters.length >= 6) return;
    // Smartly place behind Bay 2 -> Bay 1 -> Bay 3 -> intermediate spots
    const slots = [0.50, 0.18, 0.82, 0.34, 0.66, 0.08];
    final slotX = slots[_presenters.length % slots.length];
    addPresenterAt(slotX, 0.5);
  }

  void removeLastPresenter() {
    if (_presenters.isEmpty) return;
    final removed = _presenters.removeLast();
    if (_selectedPresenterId == removed.id) {
      _selectedPresenterId =
          _presenters.isNotEmpty ? _presenters.last.id : null;
    }
    notifyListeners();
    publishNow(force: true, reliable: true);
  }

  void removePresenter(String id) {
    _presenters.removeWhere((p) => p.id == id);
    if (_selectedPresenterId == id) {
      _selectedPresenterId =
          _presenters.isNotEmpty ? _presenters.first.id : null;
    }
    notifyListeners();
    publishNow(force: true, reliable: true);
  }

  void movePresenter(String id, double x, double y) {
    final index = _presenters.indexWhere((p) => p.id == id);
    if (index == -1) return;
    _presenters[index] = _presenters[index].copyWith(
      x: x.clamp(0.05, 0.95),
      y: y.clamp(0.10, 0.90),
    );
    _selectedPresenterId = id;
    notifyListeners();
    publishNow(force: false);
  }

  // ---------------------------------------------------------------------------
  // VISITOR FLOOR MAP & VITALS CONTROLS
  // ---------------------------------------------------------------------------
  void selectSubject(String id) {
    _selectedSubjectId = id;
    notifyListeners();
  }

  void addSubjectAt(double x, double y) {
    final idx = _nextManualId++;
    final hr = 68 + _rng.nextInt(24).toDouble();
    final rr = 13 + _rng.nextInt(6).toDouble();
    final subject = BoothSubject(
      id: 'p$idx',
      label: 'Subject ${idx.toString().padLeft(2, '0')}',
      x: x.clamp(0.05, 0.95),
      y: y.clamp(0.08, 0.92),
      heartRate: hr,
      respirationRate: rr,
    );
    _manualSubjects.add(subject);
    _selectedSubjectId = subject.id;
    notifyListeners();
    publishNow(force: true, reliable: true);
  }

  void addRandomSubject() {
    final x = 0.16 + _rng.nextDouble() * 0.68;
    final y = 0.20 + _rng.nextDouble() * 0.60;
    addSubjectAt(x, y);
  }

  void moveSubject(String id, double x, double y) {
    final index = _manualSubjects.indexWhere((s) => s.id == id);
    if (index == -1) return;
    _manualSubjects[index] = _manualSubjects[index].copyWith(
      x: x.clamp(0.04, 0.96),
      y: y.clamp(0.06, 0.94),
    );
    _selectedSubjectId = id;
    notifyListeners();
    publishNow(force: false);
  }

  void updateSelectedVitals({double? heartRate, double? respirationRate}) {
    final target = selectedSubject;
    if (target == null) return;
    final index = _manualSubjects.indexWhere((s) => s.id == target.id);
    if (index == -1) return;
    _manualSubjects[index] = target.copyWith(
      heartRate: heartRate?.clamp(45.0, 175.0),
      respirationRate: respirationRate?.clamp(6.0, 38.0),
    );
    notifyListeners();
    publishNow(force: false);
  }

  void removeSubject(String id) {
    _manualSubjects.removeWhere((s) => s.id == id);
    if (_selectedSubjectId == id) {
      _selectedSubjectId =
          _manualSubjects.isNotEmpty ? _manualSubjects.first.id : null;
    }
    notifyListeners();
    publishNow(force: true, reliable: true);
  }

  void clearManualSubjects() {
    _manualSubjects.clear();
    _selectedSubjectId = null;
    notifyListeners();
    publishNow(force: true, reliable: true);
  }

  void applyScenario(String scenarioId) {
    _manualSubjects.clear();
    switch (scenarioId) {
      case 'solo':
        _manualSubjects.add(
          const BoothSubject(
            id: 'p1',
            label: 'Subject 01',
            x: 0.24,
            y: 0.34,
            heartRate: 72,
            respirationRate: 14,
          ),
        );
        _nextManualId = 2;
        break;
      case 'duo':
        _manualSubjects.addAll(const [
          BoothSubject(
            id: 'p1',
            label: 'Subject 01',
            x: 0.25,
            y: 0.35,
            heartRate: 74,
            respirationRate: 15,
          ),
          BoothSubject(
            id: 'p2',
            label: 'Subject 02',
            x: 0.62,
            y: 0.46,
            heartRate: 86,
            respirationRate: 18,
          ),
        ]);
        _nextManualId = 3;
        break;
      case 'crowd':
        _manualSubjects.addAll(const [
          BoothSubject(
            id: 'p1',
            label: 'Subject 01',
            x: 0.19,
            y: 0.28,
            heartRate: 70,
            respirationRate: 14,
          ),
          BoothSubject(
            id: 'p2',
            label: 'Subject 02',
            x: 0.48,
            y: 0.38,
            heartRate: 84,
            respirationRate: 17,
          ),
          BoothSubject(
            id: 'p3',
            label: 'Subject 03',
            x: 0.78,
            y: 0.32,
            heartRate: 98,
            respirationRate: 21,
          ),
          BoothSubject(
            id: 'p4',
            label: 'Subject 04',
            x: 0.36,
            y: 0.72,
            heartRate: 64,
            respirationRate: 12,
          ),
        ]);
        _nextManualId = 5;
        break;
      case 'stress':
        _manualSubjects.addAll(const [
          BoothSubject(
            id: 'p1',
            label: 'Subject 01',
            x: 0.49,
            y: 0.34,
            heartRate: 132,
            respirationRate: 28,
          ),
          BoothSubject(
            id: 'p2',
            label: 'Subject 02',
            x: 0.76,
            y: 0.54,
            heartRate: 62,
            respirationRate: 12,
          ),
        ]);
        _nextManualId = 3;
        break;
    }
    _selectedSubjectId =
        _manualSubjects.isNotEmpty ? _manualSubjects.first.id : null;
    notifyListeners();
    publishNow(force: true, reliable: true);
  }

  // ---------------------------------------------------------------------------
  // CAMERA AUTO-DETECT STATE
  // ---------------------------------------------------------------------------
  void setDetectorType(CameraDetectorType type) {
    _detectorType = type;
    _cameraSubjects = const [];
    _detectedBoxes = const [];
    notifyListeners();
    publishNow(force: true, reliable: true);
  }

  void setCameraVitalProfile(VitalProfile profile) {
    _cameraVitalProfile = profile;
    notifyListeners();
  }

  void toggleCameraBroadcast() {
    _cameraBroadcastActive = !_cameraBroadcastActive;
    notifyListeners();
    if (_cameraBroadcastActive && _mode == ControlMode.camera) {
      publishNow(force: true, reliable: true);
    }
  }

  void toggleMirrorCameraX() {
    _mirrorCameraX = !_mirrorCameraX;
    notifyListeners();
  }

  void updateCameraDetections(
    List<BoothSubject> subjects,
    List<DetectedBox> boxes,
  ) {
    final prevEmpty = _cameraSubjects.isEmpty;
    final countChanged = subjects.length != _cameraSubjects.length;
    _cameraSubjects = subjects;
    _detectedBoxes = boxes;
    notifyListeners();

    if (_mode == ControlMode.camera && _cameraBroadcastActive) {
      // Avoid spamming empty 0-person frames; stream every live detection & count change immediately!
      if (countChanged || subjects.isNotEmpty || !prevEmpty) {
        publishNow(force: countChanged, reliable: countChanged);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // MQTT STREAMING & NATURAL DRIFT HEARTBEAT
  // ---------------------------------------------------------------------------
  void _onHeartbeatTick() {
    if (_mode == ControlMode.manual) {
      if (_naturalDriftEnabled && _manualSubjects.isNotEmpty) {
        for (int i = 0; i < _manualSubjects.length; i++) {
          final s = _manualSubjects[i];
          final hrDelta = (_rng.nextDouble() * 2.4) - 1.2;
          final rrDelta = (_rng.nextDouble() * 0.8) - 0.4;
          _manualSubjects[i] = s.copyWith(
            heartRate: (s.heartRate + hrDelta).clamp(48.0, 168.0),
            respirationRate: (s.respirationRate + rrDelta).clamp(7.0, 36.0),
          );
        }
        notifyListeners();
      }
      publishNow(force: true, isHeartbeat: true);
    } else if (_cameraBroadcastActive) {
      publishNow(force: true, isHeartbeat: true);
    }
  }

  /// Flushes the final coordinates / vitals immediately when the user lifts
  /// their finger from the floor map or sliders (ensures exact final sync even
  /// over HTTPS-443 fallback).
  void flushLiveState() {
    publishNow(force: true, reliable: true);
  }

  void publishNow({
    bool force = false,
    bool reliable = false,
    bool isHeartbeat = false,
  }) {
    final now = DateTime.now();
    if (!force && _lastPublishTime != null) {
      final elapsedMs = now.difference(_lastPublishTime!).inMilliseconds;
      if (elapsedMs < 50) return; // Ultra-responsive ~20 Hz live stream
    }

    final ok = _mqttService.publishTelemetry(
      subjects: activeSubjects,
      presenters: _presenters,
      mode: _mode,
      cameraPreset: _cameraPreset,
      screenMode: _screenMode,
      videoMuted: _videoMuted,
      reliable: reliable,
      isHeartbeat: isHeartbeat,
    );
    if (ok) {
      _lastPublishTime = now;
      _packetsSent++;
      notifyListeners();
    }
  }

  @override
  void dispose() {
    _heartbeatTimer?.cancel();
    _mqttService.disconnect();
    super.dispose();
  }
}
