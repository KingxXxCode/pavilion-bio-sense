import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'package:booth_vitals_controller/domain/models/booth_models.dart';
import 'package:booth_vitals_controller/ui/core/app_theme.dart';
import '../view_models/booth_controller_view_model.dart';

class MqttSettingsSheet extends StatefulWidget {
  const MqttSettingsSheet({super.key, required this.viewModel});

  final BoothControllerViewModel viewModel;

  @override
  State<MqttSettingsSheet> createState() => _MqttSettingsSheetState();
}

class _MqttSettingsSheetState extends State<MqttSettingsSheet> {
  late final TextEditingController _hostController;
  late final TextEditingController _portController;
  late final TextEditingController _roomController;
  late MqttTransport _transport;
  late String _wsPath;

  @override
  void initState() {
    super.initState();
    final cfg = widget.viewModel.config;
    _hostController = TextEditingController(text: cfg.host);
    _portController = TextEditingController(text: cfg.port.toString());
    _roomController = TextEditingController(text: cfg.roomId);
    _transport = cfg.transport;
    _wsPath = cfg.wsPath;
  }

  @override
  void dispose() {
    _hostController.dispose();
    _portController.dispose();
    _roomController.dispose();
    super.dispose();
  }

  void _applyPreset(BrokerPreset preset) {
    setState(() {
      _hostController.text = preset.host;
      _portController.text = preset.port.toString();
      _transport = preset.transport;
      _wsPath = preset.wsPath;
    });
  }

  Future<void> _saveAndConnect() async {
    final port = int.tryParse(_portController.text.trim()) ??
        (_transport == MqttTransport.wss ? 8084 : 1883);
    final nextConfig = MqttConfig(
      host: _hostController.text.trim().isEmpty
          ? 'broker.emqx.io'
          : _hostController.text.trim(),
      port: port,
      transport: _transport,
      wsPath: _wsPath,
      roomId: _roomController.text.trim(),
    );
    await widget.viewModel.updateConfigAndReconnect(nextConfig);
    if (mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final cleanRoom = _roomController.text.trim().isEmpty
        ? 'qu-pavilion-2026'
        : _roomController.text.trim();
    final computedTopic = 'booth/vitals/live/$cleanRoom';

    return Padding(
      padding: EdgeInsets.fromLTRB(
        20,
        18,
        20,
        24 + MediaQuery.of(context).viewInsets.bottom,
      ),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                const Text(
                  'MQTT Broker & Room',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
                ),
                const Spacer(),
                IconButton(
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            const SizedBox(height: 10),
            const Text(
              'Public Broker Presets',
              style: TextStyle(fontSize: 12, color: AppColors.slate),
            ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final preset in BrokerPreset.defaults)
                  ActionChip(
                    label: Text(preset.name),
                    backgroundColor: AppColors.surfaceRaised,
                    side: const BorderSide(color: AppColors.hairline),
                    onPressed: () => _applyPreset(preset),
                  ),
              ],
            ),
            const SizedBox(height: 14),
            TextField(
              controller: _roomController,
              onChanged: (_) => setState(() {}),
              decoration: const InputDecoration(
                labelText: 'Room Channel ID (matches laptop visualizer)',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 6),
            Row(
              children: [
                Expanded(
                  child: Text(
                    'Topic: $computedTopic',
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.cyan,
                      fontFamily: 'monospace',
                    ),
                  ),
                ),
                IconButton(
                  tooltip: 'Copy topic',
                  icon: const Icon(Icons.copy_rounded, size: 17),
                  onPressed: () {
                    Clipboard.setData(ClipboardData(text: computedTopic));
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text('Copied MQTT topic'),
                        duration: Duration(seconds: 1),
                      ),
                    );
                  },
                ),
              ],
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  flex: 3,
                  child: TextField(
                    controller: _hostController,
                    decoration: const InputDecoration(
                      labelText: 'Broker Host',
                      border: OutlineInputBorder(),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    controller: _portController,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'Port',
                      border: OutlineInputBorder(),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 12),
            SegmentedButton<MqttTransport>(
              segments: const [
                ButtonSegment(
                  value: MqttTransport.wss,
                  label: Text('WSS (Firewall Safe)'),
                  icon: Icon(Icons.lock_rounded, size: 16),
                ),
                ButtonSegment(
                  value: MqttTransport.tcp,
                  label: Text('TCP 1883'),
                  icon: Icon(Icons.cable_rounded, size: 16),
                ),
              ],
              selected: {_transport},
              onSelectionChanged: (set) {
                setState(() {
                  _transport = set.first;
                  _portController.text =
                      _transport == MqttTransport.wss ? '8084' : '1883';
                });
              },
            ),
            const SizedBox(height: 18),
            FilledButton.icon(
              style: FilledButton.styleFrom(
                backgroundColor: AppColors.cyan,
                foregroundColor: const Color(0xFF050A11),
                padding: const EdgeInsets.symmetric(vertical: 14),
              ),
              onPressed: _saveAndConnect,
              icon: const Icon(Icons.wifi_tethering_rounded),
              label: const Text(
                'Save & Connect Broker',
                style: TextStyle(fontWeight: FontWeight.w700),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
