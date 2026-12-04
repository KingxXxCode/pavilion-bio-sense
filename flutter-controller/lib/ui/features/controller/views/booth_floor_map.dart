import 'dart:math';

import 'package:flutter/material.dart';

import 'package:booth_vitals_controller/domain/models/booth_models.dart';
import 'package:booth_vitals_controller/ui/core/app_theme.dart';

/// Interactive 2D top-down map matching the exact physical exhibition booth:
///  - Top wall: 3 recessed screens + 3 monolith demo podium tables (Bay 1, 2, 3)
///  - Left wall: Side display station
///  - Open floor: Tap anywhere empty to place a visitor; drag any token smoothly.
class BoothFloorMap extends StatefulWidget {
  const BoothFloorMap({
    super.key,
    required this.subjects,
    required this.selectedId,
    required this.onSelect,
    required this.onAddAt,
    required this.onMove,
  });

  final List<BoothSubject> subjects;
  final String? selectedId;
  final ValueChanged<String> onSelect;
  final void Function(double x, double y) onAddAt;
  final void Function(String id, double x, double y) onMove;

  @override
  State<BoothFloorMap> createState() => _BoothFloorMapState();
}

class _BoothFloorMapState extends State<BoothFloorMap> {
  String? _draggingId;

  // Inner standing zone margins inside the painter rect
  static const double _padLeft = 34;
  static const double _padRight = 18;
  static const double _padTop = 64;
  static const double _padBottom = 22;

  Rect _floorRect(Size size) => Rect.fromLTRB(
        _padLeft,
        _padTop,
        size.width - _padRight,
        size.height - _padBottom,
      );

  Offset _subjectToOffset(BoothSubject s, Rect floor) {
    return Offset(
      floor.left + s.x * floor.width,
      floor.top + s.y * floor.height,
    );
  }

  (double, double) _offsetToNormalized(Offset pos, Rect floor) {
    final nx = ((pos.dx - floor.left) / floor.width).clamp(0.04, 0.96);
    final ny = ((pos.dy - floor.top) / floor.height).clamp(0.06, 0.94);
    return (nx, ny);
  }

  String? _hitTestSubject(Offset localPos, Rect floor) {
    String? closestId;
    double closestDist = 34.0;
    for (final s in widget.subjects) {
      final center = _subjectToOffset(s, floor);
      final d = (center - localPos).distance;
      if (d < closestDist) {
        closestDist = d;
        closestId = s.id;
      }
    }
    return closestId;
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final size = Size(constraints.maxWidth, constraints.maxHeight);
        final floor = _floorRect(size);

        return GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTapUp: (details) {
            final hit = _hitTestSubject(details.localPosition, floor);
            if (hit != null) {
              widget.onSelect(hit);
            } else if (floor.inflate(8).contains(details.localPosition)) {
              final (nx, ny) = _offsetToNormalized(details.localPosition, floor);
              widget.onAddAt(nx, ny);
            }
          },
          onPanStart: (details) {
            final hit = _hitTestSubject(details.localPosition, floor);
            if (hit != null) {
              _draggingId = hit;
              widget.onSelect(hit);
            }
          },
          onPanUpdate: (details) {
            final id = _draggingId;
            if (id == null) return;
            final (nx, ny) = _offsetToNormalized(details.localPosition, floor);
            widget.onMove(id, nx, ny);
          },
          onPanEnd: (_) => _draggingId = null,
          onPanCancel: () => _draggingId = null,
          child: ClipRRect(
            borderRadius: BorderRadius.circular(16),
            child: CustomPaint(
              size: size,
              painter: _BoothFloorPainter(
                floor: floor,
                subjects: widget.subjects,
                selectedId: widget.selectedId,
              ),
            ),
          ),
        );
      },
    );
  }
}

class _BoothFloorPainter extends CustomPainter {
  const _BoothFloorPainter({
    required this.floor,
    required this.subjects,
    required this.selectedId,
  });

  final Rect floor;
  final List<BoothSubject> subjects;
  final String? selectedId;

  @override
  void paint(Canvas canvas, Size size) {
    // Obsidian booth floor background
    final bgPaint = Paint()
      ..shader = const LinearGradient(
        begin: Alignment.topCenter,
        end: Alignment.bottomCenter,
        colors: [Color(0xFF0E141E), Color(0xFF090D14)],
      ).createShader(Offset.zero & size);
    canvas.drawRect(Offset.zero & size, bgPaint);

    // Subtle precision coordinate grid inside standing floor zone
    final gridPaint = Paint()
      ..color = const Color(0x183CE8FF)
      ..strokeWidth = 1;
    const cols = 6;
    const rows = 4;
    for (int i = 0; i <= cols; i++) {
      final x = floor.left + (floor.width / cols) * i;
      canvas.drawLine(Offset(x, floor.top), Offset(x, floor.bottom), gridPaint);
    }
    for (int j = 0; j <= rows; j++) {
      final y = floor.top + (floor.height / rows) * j;
      canvas.drawLine(Offset(floor.left, y), Offset(floor.right, y), gridPaint);
    }

    // Radar sweep arcs radiating from Center Bay 2 sensor
    final sensorPos = Offset(floor.center.dx, floor.top - 6);
    final arcPaint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.1;
    for (int r = 1; r <= 4; r++) {
      final radius = (floor.height * 0.25) * r;
      arcPaint.color = AppColors.cyan.withValues(alpha: 0.16 - r * 0.025);
      canvas.drawArc(
        Rect.fromCircle(center: sensorPos, radius: radius),
        0.18,
        pi - 0.36,
        false,
        arcPaint,
      );
    }

    // Left Side Station wall bay + table indicator (faithful to booth video)
    final sideWallRect = Rect.fromLTWH(
      6,
      floor.top + floor.height * 0.22,
      14,
      floor.height * 0.42,
    );
    canvas.drawRRect(
      RRect.fromRectAndRadius(sideWallRect, const Radius.circular(3)),
      Paint()..color = const Color(0xFF1A2230),
    );
    canvas.drawLine(
      Offset(sideWallRect.left + 2, sideWallRect.top + 8),
      Offset(sideWallRect.left + 2, sideWallRect.bottom - 8),
      Paint()
        ..color = AppColors.cyan.withValues(alpha: 0.7)
        ..strokeWidth = 2.5,
    );

    // Top main wall: 3 Modular Wall Bays + Recessed Screens + Monolith Tables
    final bayCount = 3;
    final bayGap = 12.0;
    final bayW = (floor.width - bayGap * (bayCount - 1)) / bayCount;
    for (int i = 0; i < bayCount; i++) {
      final left = floor.left + i * (bayW + bayGap);

      // Wall screen glowing strip behind table
      final screenBar = Rect.fromLTWH(left + bayW * 0.12, 10, bayW * 0.76, 5);
      canvas.drawRRect(
        RRect.fromRectAndRadius(screenBar, const Radius.circular(3)),
        Paint()..color = AppColors.cyan.withValues(alpha: 0.85),
      );

      // Monolith podium table body
      final tableRect = Rect.fromLTWH(left + 4, 21, bayW - 8, 28);
      canvas.drawRRect(
        RRect.fromRectAndRadius(tableRect, const Radius.circular(5)),
        Paint()..color = const Color(0xFF171E2B),
      );
      canvas.drawRRect(
        RRect.fromRectAndRadius(tableRect, const Radius.circular(5)),
        Paint()
          ..style = PaintingStyle.stroke
          ..color = AppColors.cyan.withValues(alpha: 0.32)
          ..strokeWidth = 1.2,
      );

      // Bay label
      final tp = TextPainter(
        text: TextSpan(
          text: 'Bay ${i + 1}',
          style: const TextStyle(
            color: AppColors.slate,
            fontSize: 10.5,
            fontWeight: FontWeight.w600,
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(
        canvas,
        Offset(
          tableRect.center.dx - tp.width / 2,
          tableRect.center.dy - tp.height / 2,
        ),
      );
    }

    // Center Bio-Radar Sensor pod dot on Bay 2 front edge
    canvas.drawCircle(sensorPos, 4.5, Paint()..color = AppColors.cyan);

    // Floor boundary border
    canvas.drawRRect(
      RRect.fromRectAndRadius(floor, const Radius.circular(8)),
      Paint()
        ..style = PaintingStyle.stroke
        ..color = AppColors.cyan.withValues(alpha: 0.25)
        ..strokeWidth = 1.2,
    );

    // Empty hint text
    if (subjects.isEmpty) {
      final hint = TextPainter(
        text: const TextSpan(
          text: 'Tap anywhere on the booth floor to place a visitor',
          style: TextStyle(color: AppColors.slate, fontSize: 12.5),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      hint.paint(
        canvas,
        Offset(floor.center.dx - hint.width / 2, floor.center.dy - hint.height / 2),
      );
    }

    // Draw each subject + sensing line + vitals pill
    for (int i = 0; i < subjects.length; i++) {
      final s = subjects[i];
      final center = Offset(
        floor.left + s.x * floor.width,
        floor.top + s.y * floor.height,
      );
      final accent = AppColors.forHeartRate(s.heartRate);
      final isSelected = s.id == selectedId;

      // Dashed-look subtle sensing tether from center sensor
      canvas.drawLine(
        sensorPos,
        center,
        Paint()
          ..color = accent.withValues(alpha: isSelected ? 0.42 : 0.18)
          ..strokeWidth = isSelected ? 1.6 : 1.0,
      );

      // Outer selection ring
      if (isSelected) {
        canvas.drawCircle(
          center,
          24,
          Paint()..color = accent.withValues(alpha: 0.16),
        );
        canvas.drawCircle(
          center,
          24,
          Paint()
            ..style = PaintingStyle.stroke
            ..color = accent
            ..strokeWidth = 1.8,
        );
      }

      // Subject circular token
      canvas.drawCircle(center, 16, Paint()..color = const Color(0xFF0E1522));
      canvas.drawCircle(
        center,
        16,
        Paint()
          ..style = PaintingStyle.stroke
          ..color = accent
          ..strokeWidth = 2.2,
      );

      final shortTag = TextPainter(
        text: TextSpan(
          text: 'S${i + 1}',
          style: const TextStyle(
            color: AppColors.alabaster,
            fontSize: 11.5,
            fontWeight: FontWeight.w700,
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      shortTag.paint(
        canvas,
        Offset(center.dx - shortTag.width / 2, center.dy - shortTag.height / 2),
      );

      // Compact vitals readout under token
      final vitalsTp = TextPainter(
        text: TextSpan(
          text: '${s.heartRate.round()} · ${s.respirationRate.round()}',
          style: TextStyle(
            color: accent,
            fontSize: 10,
            fontWeight: FontWeight.w600,
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      vitalsTp.paint(
        canvas,
        Offset(center.dx - vitalsTp.width / 2, center.dy + 19),
      );
    }

    // Outer frame border
    canvas.drawRRect(
      RRect.fromRectAndRadius(Offset.zero & size, const Radius.circular(16)),
      Paint()
        ..style = PaintingStyle.stroke
        ..color = AppColors.hairline
        ..strokeWidth = 1.2,
    );
  }

  @override
  bool shouldRepaint(covariant _BoothFloorPainter oldDelegate) => true;
}
