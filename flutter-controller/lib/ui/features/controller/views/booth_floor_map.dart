import 'dart:math';

import 'package:flutter/material.dart';

import 'package:booth_vitals_controller/domain/models/booth_models.dart';
import 'package:booth_vitals_controller/ui/core/app_theme.dart';

/// Interactive top-down booth map faithfully showing:
///  1. Top glowing Wall Screens (playing HAYAT video)
///  2. Gold Presenter Corridor between the screens & tables (tap to add / drag P1..Pn)
///  3. 3 Monolithic Bay Tables (Bay 1, Bay 2, Bay 3)
///  4. Cyan Visitor Floor Zone (tap to add / drag S1..Sn)
class BoothFloorMap extends StatefulWidget {
  const BoothFloorMap({
    super.key,
    required this.subjects,
    required this.presenters,
    required this.selectedSubjectId,
    required this.selectedPresenterId,
    required this.onSelectSubject,
    required this.onAddSubjectAt,
    required this.onMoveSubject,
    required this.onSelectPresenter,
    required this.onAddPresenterAt,
    required this.onMovePresenter,
    required this.onDragActiveChanged,
  });

  final List<BoothSubject> subjects;
  final List<BoothPresenter> presenters;
  final String? selectedSubjectId;
  final String? selectedPresenterId;
  final ValueChanged<String> onSelectSubject;
  final void Function(double x, double y) onAddSubjectAt;
  final void Function(String id, double x, double y) onMoveSubject;
  final ValueChanged<String> onSelectPresenter;
  final void Function(double x, double y) onAddPresenterAt;
  final void Function(String id, double x, double y) onMovePresenter;
  final ValueChanged<bool> onDragActiveChanged;

  @override
  State<BoothFloorMap> createState() => _BoothFloorMapState();
}

enum _DragKind { none, visitor, presenter }

class _BoothFloorMapState extends State<BoothFloorMap> {
  _DragKind _dragKind = _DragKind.none;
  String? _dragId;
  Offset? _pointerDownPos;
  bool _didMove = false;

  static const double _padLeft = 32;
  static const double _padRight = 16;
  static const double _screensY = 10;
  static const double _corridorTop = 22;
  static const double _corridorBottom = 72;
  static const double _tablesTop = 78;
  static const double _tablesBottom = 104;
  static const double _visitorTop = 114;
  static const double _padBottom = 18;

  Rect _corridorRect(Size size) =>
      Rect.fromLTRB(_padLeft, _corridorTop, size.width - _padRight, _corridorBottom);

  Rect _visitorRect(Size size) => Rect.fromLTRB(
        _padLeft,
        _visitorTop,
        size.width - _padRight,
        size.height - _padBottom,
      );

  Offset _toOffset(double nx, double ny, Rect rect) =>
      Offset(rect.left + nx * rect.width, rect.top + ny * rect.height);

  (double, double) _toNorm(Offset pos, Rect rect) => (
        ((pos.dx - rect.left) / rect.width).clamp(0.05, 0.95),
        ((pos.dy - rect.top) / rect.height).clamp(0.08, 0.92),
      );

  String? _hitPresenter(Offset pos, Rect corridor) {
    String? best;
    double bestD = 30;
    for (final p in widget.presenters) {
      final d = (_toOffset(p.x, p.y, corridor) - pos).distance;
      if (d < bestD) {
        bestD = d;
        best = p.id;
      }
    }
    return best;
  }

  String? _hitVisitor(Offset pos, Rect floor) {
    String? best;
    double bestD = 34;
    for (final s in widget.subjects) {
      final d = (_toOffset(s.x, s.y, floor) - pos).distance;
      if (d < bestD) {
        bestD = d;
        best = s.id;
      }
    }
    return best;
  }

  void _handleDown(Offset pos, Rect corridor, Rect floor) {
    _pointerDownPos = pos;
    _didMove = false;

    final hitP = _hitPresenter(pos, corridor);
    if (hitP != null) {
      _dragKind = _DragKind.presenter;
      _dragId = hitP;
      widget.onSelectPresenter(hitP);
      widget.onDragActiveChanged(true);
      return;
    }

    final hitV = _hitVisitor(pos, floor);
    if (hitV != null) {
      _dragKind = _DragKind.visitor;
      _dragId = hitV;
      widget.onSelectSubject(hitV);
      widget.onDragActiveChanged(true);
      return;
    }

    _dragKind = _DragKind.none;
    _dragId = null;
  }

  void _handleMove(Offset pos, Rect corridor, Rect floor) {
    if (_pointerDownPos != null && (pos - _pointerDownPos!).distance > 5) {
      _didMove = true;
    }
    if (_dragId == null || _dragKind == _DragKind.none) return;

    if (_dragKind == _DragKind.presenter) {
      final (nx, ny) = _toNorm(pos, corridor);
      widget.onMovePresenter(_dragId!, nx, ny);
    } else if (_dragKind == _DragKind.visitor) {
      final (nx, ny) = _toNorm(pos, floor);
      widget.onMoveSubject(_dragId!, nx, ny);
    }
  }

  void _handleUp(Offset pos, Rect corridor, Rect floor) {
    final wasDraggingToken = _dragKind != _DragKind.none;
    if (wasDraggingToken) {
      widget.onDragActiveChanged(false);
    }

    if (!wasDraggingToken && !_didMove) {
      if (corridor.inflate(4).contains(pos)) {
        final (nx, ny) = _toNorm(pos, corridor);
        widget.onAddPresenterAt(nx, ny);
      } else if (floor.inflate(6).contains(pos)) {
        final (nx, ny) = _toNorm(pos, floor);
        widget.onAddSubjectAt(nx, ny);
      }
    }

    _dragKind = _DragKind.none;
    _dragId = null;
    _pointerDownPos = null;
    _didMove = false;
  }

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final size = Size(constraints.maxWidth, constraints.maxHeight);
        final corridor = _corridorRect(size);
        final floor = _visitorRect(size);

        return Listener(
          behavior: HitTestBehavior.opaque,
          onPointerDown: (e) => _handleDown(e.localPosition, corridor, floor),
          onPointerMove: (e) => _handleMove(e.localPosition, corridor, floor),
          onPointerUp: (e) => _handleUp(e.localPosition, corridor, floor),
          onPointerCancel: (_) {
            if (_dragKind != _DragKind.none) {
              widget.onDragActiveChanged(false);
            }
            _dragKind = _DragKind.none;
            _dragId = null;
          },
          child: ClipRRect(
            borderRadius: BorderRadius.circular(16),
            child: CustomPaint(
              size: size,
              painter: _BoothFloorPainter(
                corridor: corridor,
                floor: floor,
                screensY: _screensY,
                tablesTop: _tablesTop,
                tablesBottom: _tablesBottom,
                subjects: widget.subjects,
                presenters: widget.presenters,
                selectedSubjectId: widget.selectedSubjectId,
                selectedPresenterId: widget.selectedPresenterId,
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
    required this.corridor,
    required this.floor,
    required this.screensY,
    required this.tablesTop,
    required this.tablesBottom,
    required this.subjects,
    required this.presenters,
    required this.selectedSubjectId,
    required this.selectedPresenterId,
  });

  final Rect corridor;
  final Rect floor;
  final double screensY;
  final double tablesTop;
  final double tablesBottom;
  final List<BoothSubject> subjects;
  final List<BoothPresenter> presenters;
  final String? selectedSubjectId;
  final String? selectedPresenterId;

  static const Color _gold = Color(0xFFF6BE58);

  @override
  void paint(Canvas canvas, Size size) {
    // Background
    canvas.drawRect(
      Offset.zero & size,
      Paint()
        ..shader = const LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [Color(0xFF0E141E), Color(0xFF090D14)],
        ).createShader(Offset.zero & size),
    );

    // 1. Top Wall Screens strip
    const bayCount = 3;
    const bayGap = 10.0;
    final bayW = (floor.width - bayGap * (bayCount - 1)) / bayCount;
    for (int i = 0; i < bayCount; i++) {
      final left = floor.left + i * (bayW + bayGap);
      final screenBar = Rect.fromLTWH(left + bayW * 0.1, screensY, bayW * 0.8, 5);
      canvas.drawRRect(
        RRect.fromRectAndRadius(screenBar, const Radius.circular(3)),
        Paint()..color = AppColors.cyan.withValues(alpha: 0.9),
      );
    }

    // 2. Illuminated Gold Presenter Corridor (between wall screens & demo tables!)
    canvas.drawRRect(
      RRect.fromRectAndRadius(corridor, const Radius.circular(8)),
      Paint()..color = _gold.withValues(alpha: 0.08),
    );
    canvas.drawRRect(
      RRect.fromRectAndRadius(corridor, const Radius.circular(8)),
      Paint()
        ..style = PaintingStyle.stroke
        ..color = _gold.withValues(alpha: 0.42)
        ..strokeWidth = 1.2,
    );

    if (presenters.isEmpty) {
      final pHint = TextPainter(
        text: TextSpan(
          text: 'Presenter Corridor — tap here to place presenter',
          style: TextStyle(color: _gold.withValues(alpha: 0.72), fontSize: 10.5),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      pHint.paint(
        canvas,
        Offset(
          corridor.center.dx - pHint.width / 2,
          corridor.center.dy - pHint.height / 2,
        ),
      );
    }

    // 3. Monolith Demo Tables (Bay 1, Bay 2, Bay 3)
    for (int i = 0; i < bayCount; i++) {
      final left = floor.left + i * (bayW + bayGap);
      final tableRect =
          Rect.fromLTRB(left + 3, tablesTop, left + bayW - 3, tablesBottom);
      canvas.drawRRect(
        RRect.fromRectAndRadius(tableRect, const Radius.circular(5)),
        Paint()..color = const Color(0xFF171E2B),
      );
      canvas.drawRRect(
        RRect.fromRectAndRadius(tableRect, const Radius.circular(5)),
        Paint()
          ..style = PaintingStyle.stroke
          ..color = AppColors.cyan.withValues(alpha: 0.36)
          ..strokeWidth = 1.2,
      );

      final tp = TextPainter(
        text: TextSpan(
          text: 'Bay ${i + 1}',
          style: const TextStyle(
            color: AppColors.slate,
            fontSize: 10,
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

    // Center Bio-Radar Sensor pod dot on front edge of Bay 2 table
    final sensorPos = Offset(floor.center.dx, tablesBottom + 3);
    canvas.drawCircle(sensorPos, 4.5, Paint()..color = AppColors.cyan);

    // 4. Visitor Sensing Floor Grid
    final gridPaint = Paint()
      ..color = const Color(0x183CE8FF)
      ..strokeWidth = 1;
    for (int i = 0; i <= 6; i++) {
      final x = floor.left + (floor.width / 6) * i;
      canvas.drawLine(Offset(x, floor.top), Offset(x, floor.bottom), gridPaint);
    }
    for (int j = 0; j <= 4; j++) {
      final y = floor.top + (floor.height / 4) * j;
      canvas.drawLine(Offset(floor.left, y), Offset(floor.right, y), gridPaint);
    }

    // Radar sweep arcs
    final arcPaint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.1;
    for (int r = 1; r <= 4; r++) {
      final radius = (floor.height * 0.26) * r;
      arcPaint.color = AppColors.cyan.withValues(alpha: 0.16 - r * 0.025);
      canvas.drawArc(
        Rect.fromCircle(center: sensorPos, radius: radius),
        0.18,
        pi - 0.36,
        false,
        arcPaint,
      );
    }

    // Left Side Station
    final sideWallRect = Rect.fromLTWH(
      6,
      floor.top + floor.height * 0.18,
      14,
      floor.height * 0.45,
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

    canvas.drawRRect(
      RRect.fromRectAndRadius(floor, const Radius.circular(8)),
      Paint()
        ..style = PaintingStyle.stroke
        ..color = AppColors.cyan.withValues(alpha: 0.25)
        ..strokeWidth = 1.2,
    );

    if (subjects.isEmpty) {
      final hint = TextPainter(
        text: const TextSpan(
          text: 'Visitor Zone — tap anywhere here to place a visitor',
          style: TextStyle(color: AppColors.slate, fontSize: 12),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      hint.paint(
        canvas,
        Offset(
          floor.center.dx - hint.width / 2,
          floor.center.dy - hint.height / 2,
        ),
      );
    }

    // 5. Draw Presenter Tokens (Gold) inside Presenter Corridor
    for (int i = 0; i < presenters.length; i++) {
      final p = presenters[i];
      final center = Offset(
        corridor.left + p.x * corridor.width,
        corridor.top + p.y * corridor.height,
      );
      final isSelected = p.id == selectedPresenterId;

      if (isSelected) {
        canvas.drawCircle(center, 19, Paint()..color = _gold.withValues(alpha: 0.18));
        canvas.drawCircle(
          center,
          19,
          Paint()
            ..style = PaintingStyle.stroke
            ..color = _gold
            ..strokeWidth = 1.6,
        );
      }

      canvas.drawCircle(center, 13.5, Paint()..color = const Color(0xFF1A150B));
      canvas.drawCircle(
        center,
        13.5,
        Paint()
          ..style = PaintingStyle.stroke
          ..color = _gold
          ..strokeWidth = 2.0,
      );

      final tp = TextPainter(
        text: TextSpan(
          text: 'P${i + 1}',
          style: const TextStyle(
            color: Color(0xFFFFE5A3),
            fontSize: 10.5,
            fontWeight: FontWeight.w700,
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(
        canvas,
        Offset(center.dx - tp.width / 2, center.dy - tp.height / 2),
      );
    }

    // 6. Draw Visitor Tokens (Cyan/Coral) inside Visitor Zone
    for (int i = 0; i < subjects.length; i++) {
      final s = subjects[i];
      final center = Offset(
        floor.left + s.x * floor.width,
        floor.top + s.y * floor.height,
      );
      final accent = AppColors.forHeartRate(s.heartRate);
      final isSelected = s.id == selectedSubjectId;

      canvas.drawLine(
        sensorPos,
        center,
        Paint()
          ..color = accent.withValues(alpha: isSelected ? 0.42 : 0.18)
          ..strokeWidth = isSelected ? 1.6 : 1.0,
      );

      if (isSelected) {
        canvas.drawCircle(
          center,
          23,
          Paint()..color = accent.withValues(alpha: 0.16),
        );
        canvas.drawCircle(
          center,
          23,
          Paint()
            ..style = PaintingStyle.stroke
            ..color = accent
            ..strokeWidth = 1.8,
        );
      }

      canvas.drawCircle(center, 15, Paint()..color = const Color(0xFF0E1522));
      canvas.drawCircle(
        center,
        15,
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
            fontSize: 11,
            fontWeight: FontWeight.w700,
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      shortTag.paint(
        canvas,
        Offset(center.dx - shortTag.width / 2, center.dy - shortTag.height / 2),
      );

      final vitalsTp = TextPainter(
        text: TextSpan(
          text: '${s.heartRate.round()} / ${s.respirationRate.round()}',
          style: TextStyle(
            color: accent,
            fontSize: 9.5,
            fontWeight: FontWeight.w600,
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      vitalsTp.paint(
        canvas,
        Offset(center.dx - vitalsTp.width / 2, center.dy + 25),
      );
    }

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
