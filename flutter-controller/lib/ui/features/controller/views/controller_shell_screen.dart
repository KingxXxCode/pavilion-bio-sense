import 'package:flutter/material.dart';

import 'package:booth_vitals_controller/domain/models/booth_models.dart';
import 'package:booth_vitals_controller/ui/core/app_theme.dart';
import '../view_models/booth_controller_view_model.dart';
import 'camera_detect_view.dart';
import 'manual_control_view.dart';
import 'settings_sheet.dart';

class ControllerShellScreen extends StatelessWidget {
  const ControllerShellScreen({super.key, required this.viewModel});

  final BoothControllerViewModel viewModel;

  Color _statusColor(MqttLinkStatus status) {
    switch (status) {
      case MqttLinkStatus.connected:
        return AppColors.mint;
      case MqttLinkStatus.connecting:
        return AppColors.amber;
      case MqttLinkStatus.error:
      case MqttLinkStatus.disconnected:
        return AppColors.coral;
    }
  }

  void _openSettings(BuildContext context) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(22)),
      ),
      builder: (_) => MqttSettingsSheet(viewModel: viewModel),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: viewModel,
      builder: (context, _) {
        final dotColor = _statusColor(viewModel.mqttStatus);
        return Scaffold(
          appBar: AppBar(
            titleSpacing: 16,
            title: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Pavilion Bio-Sense',
                  style: TextStyle(
                    fontSize: 16.5,
                    fontWeight: FontWeight.w700,
                    letterSpacing: -0.2,
                  ),
                ),
                const SizedBox(height: 2),
                GestureDetector(
                  onTap: viewModel.mqttStatus == MqttLinkStatus.connected
                      ? () => _openSettings(context)
                      : viewModel.reconnect,
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        width: 8,
                        height: 8,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: dotColor,
                          boxShadow: [
                            BoxShadow(
                              color: dotColor.withValues(alpha: 0.65),
                              blurRadius: 8,
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(width: 6),
                      Flexible(
                        child: Text(
                          '${viewModel.mqttMessage}  TX #${viewModel.packetsSent}',
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 11.5,
                            color: AppColors.slate,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            actions: [
              if (viewModel.mqttStatus != MqttLinkStatus.connected)
                IconButton(
                  tooltip: 'Reconnect Link',
                  icon: const Icon(Icons.refresh_rounded, color: AppColors.cyan),
                  onPressed: viewModel.reconnect,
                ),
              IconButton(
                tooltip: 'Sync & Room Settings',
                icon: const Icon(Icons.tune_rounded),
                onPressed: () => _openSettings(context),
              ),
              const SizedBox(width: 4),
            ],
          ),
          body: Column(
            children: [
              // Clean 2-mode segmented toggle: Manual Booth Map vs Camera AI Mode
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
                child: SizedBox(
                  width: double.infinity,
                  child: SegmentedButton<ControlMode>(
                    segments: const [
                      ButtonSegment(
                        value: ControlMode.manual,
                        label: Text('Manual Map'),
                        icon: Icon(Icons.touch_app_rounded, size: 18),
                      ),
                      ButtonSegment(
                        value: ControlMode.camera,
                        label: Text('Camera Detect'),
                        icon: Icon(Icons.videocam_rounded, size: 18),
                      ),
                    ],
                    selected: {viewModel.mode},
                    onSelectionChanged: (set) => viewModel.setMode(set.first),
                  ),
                ),
              ),

              Expanded(
                child: viewModel.mode == ControlMode.manual
                    ? ManualControlView(viewModel: viewModel)
                    : CameraDetectView(viewModel: viewModel),
              ),
            ],
          ),
        );
      },
    );
  }
}
