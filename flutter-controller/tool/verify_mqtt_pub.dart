import 'package:booth_vitals_controller/data/services/mqtt_publisher_service.dart';
import 'package:booth_vitals_controller/domain/models/booth_models.dart';

Future<void> main(List<String> args) async {
  final roomId = args.isNotEmpty ? args.first : 'e2e-verify';
  final service = MqttPublisherService();
  service.onStatusChanged = (status, msg) {
    // ignore: avoid_print
    print('PUB_STATUS:${status.name}:$msg');
  };

  await service.connect(MqttConfig(roomId: roomId));
  if (service.status != MqttLinkStatus.connected) {
    // ignore: avoid_print
    print('PUB_FAILED:${service.statusMessage}');
    return;
  }

  final ok = service.publishTelemetry(
    mode: ControlMode.manual,
    cameraPreset: 'hero',
    presenters: const [
      BoothPresenter(id: 'pres1', label: 'Presenter 01', x: 0.5, y: 0.5),
    ],
    subjects: const [
      BoothSubject(
        id: 'p1',
        label: 'Subject 01',
        x: 0.32,
        y: 0.44,
        heartRate: 78,
        respirationRate: 16,
      ),
    ],
  );
  // ignore: avoid_print
  print('PUB_SENT:$ok:${service.config.topic}');
  await Future<void>.delayed(const Duration(milliseconds: 500));
  service.disconnect();
}
