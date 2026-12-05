import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'package:booth_vitals_controller/ui/core/app_theme.dart';
import '../view_models/booth_controller_view_model.dart';

class MqttSettingsSheet extends StatefulWidget {
  const MqttSettingsSheet({super.key, required this.viewModel});

  final BoothControllerViewModel viewModel;

  @override
  State<MqttSettingsSheet> createState() => _MqttSettingsSheetState();
}

class _MqttSettingsSheetState extends State<MqttSettingsSheet> {
  late final TextEditingController _roomController;

  @override
  void initState() {
    super.initState();
    _roomController = TextEditingController(text: widget.viewModel.config.roomId);
  }

  @override
  void dispose() {
    _roomController.dispose();
    super.dispose();
  }

  String _sanitizeRoom(String raw) {
    final cleaned = raw
        .trim()
        .toLowerCase()
        .replaceAll(RegExp(r'[^a-z0-9-]+'), '-')
        .replaceAll(RegExp(r'^-+|-+$'), '');
    return cleaned.isEmpty ? 'qu-pavilion-2026' : cleaned;
  }

  Future<void> _saveAndConnect() async {
    final nextRoom = _sanitizeRoom(_roomController.text);
    final nextConfig = widget.viewModel.config.copyWith(roomId: nextRoom);
    await widget.viewModel.updateConfigAndReconnect(nextConfig);
    if (mounted) Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final cleanRoom = _sanitizeRoom(_roomController.text);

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
                  'Realtime Sync & Room',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
                ),
                const Spacer(),
                IconButton(
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppColors.surfaceRaised,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: AppColors.hairline),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Row(
                    children: [
                      Icon(Icons.bolt_rounded, size: 17, color: AppColors.mint),
                      SizedBox(width: 6),
                      Text(
                        'Zero-MQTT Port-443 Engine',
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w700,
                          color: AppColors.mint,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'Streams directly phone-to-laptop via WebRTC P2P DataChannel (<15ms) with automatic HTTPS-443 Cloud Relay & Local Sync fallback. Works on university WiFi and 4G/5G without blocked MQTT ports.',
                    style: TextStyle(
                      fontSize: 12,
                      height: 1.4,
                      color: AppColors.slate,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    'Status: ${widget.viewModel.mqttMessage}',
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.cyan,
                      fontFamily: 'monospace',
                    ),
                  ),
                ],
              ),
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
                    'Active Room: $cleanRoom',
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.cyan,
                      fontFamily: 'monospace',
                    ),
                  ),
                ),
                IconButton(
                  tooltip: 'Copy Room ID',
                  icon: const Icon(Icons.copy_rounded, size: 17),
                  onPressed: () {
                    Clipboard.setData(ClipboardData(text: cleanRoom));
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text('Copied Room Channel ID'),
                        duration: Duration(seconds: 1),
                      ),
                    );
                  },
                ),
              ],
            ),
            const SizedBox(height: 16),
            FilledButton.icon(
              style: FilledButton.styleFrom(
                backgroundColor: AppColors.cyan,
                foregroundColor: const Color(0xFF050A11),
                padding: const EdgeInsets.symmetric(vertical: 14),
              ),
              onPressed: _saveAndConnect,
              icon: const Icon(Icons.wifi_tethering_rounded),
              label: const Text(
                'Apply Room & Re-Link',
                style: TextStyle(fontWeight: FontWeight.w700),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
