import 'package:booth_vitals_controller/domain/models/booth_models.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('BoothSubject serializes clamped vitals JSON matching web visualizer schema', () {
    const subject = BoothSubject(
      id: 'p1',
      label: 'Subject 01',
      x: 0.25432,
      y: 0.4211,
      heartRate: 122.4,
      respirationRate: 27.6,
    );

    final json = subject.toJson();
    expect(json['id'], 'p1');
    expect(json['label'], 'Subject 01');
    expect(json['x'], 0.254);
    expect(json['y'], 0.421);
    expect(json['heartRate'], 122);
    expect(json['respirationRate'], 28);
    expect(json['state'], 'elevated');
  });

  test('BoothPresenter serializes clamped corridor coordinates', () {
    const presenter = BoothPresenter(
      id: 'pres1',
      label: 'Presenter 01',
      x: 0.51234,
      y: 0.49876,
    );
    final json = presenter.toJson();
    expect(json['id'], 'pres1');
    expect(json['label'], 'Presenter 01');
    expect(json['x'], 0.512);
    expect(json['y'], 0.499);
  });

  test('MqttConfig builds normalized topic and WSS URI', () {
    const cfg = MqttConfig(roomId: ' /qu-demo-2026/ ');
    expect(cfg.cleanRoomId, 'qu-demo-2026');
    expect(cfg.topic, 'booth/vitals/live/qu-demo-2026');
    expect(cfg.serverUri, 'wss://broker.emqx.io:8084/mqtt');
  });
}
