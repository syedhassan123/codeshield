"""
Read-only FYP analysis graphs for CodeShield head pose and eye gaze.

Values are copied from the current source. This script does not import or
change application code, thresholds, or warning timings.
"""

from __future__ import annotations

from pathlib import Path

import textwrap

import matplotlib.pyplot as plt
import numpy as np
from matplotlib.backends.backend_pdf import PdfPages
from matplotlib.colors import ListedColormap
from matplotlib.patches import Patch

OUT = Path(__file__).resolve().parent
PNG = OUT / "png"
SVG = OUT / "svg"
PNG.mkdir(parents=True, exist_ok=True)
SVG.mkdir(parents=True, exist_ok=True)

GREEN = "#2E7D4F"
ORANGE = "#E08A1E"
RED = "#C0392B"
BLUE = "#1F4E79"
GRAY = "#5C6770"
LIGHT = "#F4F6F8"

# head-pose-constants.ts
HEAD_ANGLE = 25
HEAD_WARN_S = 5
HEAD_PROLONGED_S = 10
HEAD_REPEAT_COUNT = 3
HEAD_REPEAT_WINDOW_S = 300
HEAD_EVENT_COOLDOWN_S = 5

# eye-gaze-constants.ts
GAZE_LEFT = 0.06
GAZE_RIGHT = 0.06
GAZE_DOWN = 0.10
GAZE_WARN_S = 5
GAZE_PROLONGED_S = 10
GAZE_EVENT_COOLDOWN_S = 5
GAZE_MIN_CONF = 0.20
ABS_CENTER_MIN = 0.35
ABS_CENTER_MAX = 0.65
ABS_DOWN = 0.68
BASELINE_MIN_SAMPLES = 8
BASELINE_WINDOW = 10
BASELINE_MAX_SPREAD = 0.15
BASELINE_MAX_YAW = 12
BASELINE_MAX_PITCH = 12
SMOOTH_WINDOW = 5
SMOOTH_AGREE = 3
EXTREME_YAW = 35
EXTREME_PITCH = 30
SOFT_YAW = 18

# alert-audio.ts
DISMISS_S = 1.5
AUDIO_COOLDOWN_S = 30

# face/constants.ts
FACE_INTERVAL_MS = 500


def style_ax(ax, title, xlabel, ylabel):
    ax.set_title(title, loc="left", fontsize=12, color=BLUE, pad=10, fontweight="semibold")
    ax.set_xlabel(xlabel, fontsize=10)
    ax.set_ylabel(ylabel, fontsize=10)
    ax.grid(True, color="#D5DCE3", linewidth=0.6)
    ax.set_axisbelow(True)
    for spine in ax.spines.values():
        spine.set_color("#C5CED6")


def save(fig, stem):
    fig.savefig(PNG / f"{stem}.png", dpi=220, bbox_inches="tight", facecolor="white")
    fig.savefig(SVG / f"{stem}.svg", bbox_inches="tight", facecolor="white")


def caption(fig, text):
    wrapped = "\n".join(textwrap.wrap(text, width=148))
    fig.text(0.01, -0.01, wrapped, ha="left", va="top", fontsize=8, color=GRAY)


def fig_head_pose():
    fig, axes = plt.subplots(1, 2, figsize=(11.2, 4.6), sharey=True)
    angles = np.linspace(-60, 60, 481)
    for ax, name in zip(axes, ("Yaw", "Pitch")):
        normal = np.abs(angles) < HEAD_ANGLE
        away = ~normal
        ax.fill_between(angles, 0, 1, where=normal, color=GREEN, alpha=0.28, label="NORMAL: |angle| < 25°")
        ax.fill_between(angles, 0, 1, where=away & (angles < 0), color=ORANGE, alpha=0.35, label="Away, negative side")
        ax.fill_between(angles, 0, 1, where=away & (angles > 0), color=RED, alpha=0.28, label="Away, positive side")
        ax.axvline(-HEAD_ANGLE, color=RED, linestyle="--", linewidth=1.2)
        ax.axvline(HEAD_ANGLE, color=RED, linestyle="--", linewidth=1.2)
        ax.axvline(0, color=BLUE, linewidth=0.8)
        ax.set_xlim(-60, 60)
        ax.set_ylim(0, 1)
        ax.set_yticks([])
        style_ax(
            ax,
            f"{name} classification",
            f"{name} (degrees)",
            "Classification band",
        )
        ax.legend(loc="upper center", fontsize=7.5, frameon=False)
    fig.suptitle(
        "Head pose detection — significant-angle threshold",
        fontsize=14,
        color=BLUE,
        fontweight="semibold",
        x=0.01,
        ha="left",
    )
    caption(
        fig,
        "Source: src/lib/face/head-pose-orientation.ts classifyHeadOrientation(); "
        "src/lib/face/head-pose-constants.ts MIN_SIGNIFICANT_HEAD_ANGLE_DEG = 25. "
        "NORMAL only when |yaw| < 25 and |pitch| < 25. At exactly 25° the head is not NORMAL. "
        "If both axes are at least 25°, the larger absolute angle wins; a tie uses yaw. "
        "Positive yaw is RIGHT, negative yaw is LEFT, positive pitch is DOWN, negative pitch is UP. "
        "Angles are degrees from the MediaPipe facial matrix after the monitoring remap "
        "(monitoring yaw = raw pitch, monitoring pitch = raw roll). "
        "A first popup still requires the away orientation to last 5 seconds. "
        "Orange and red here mark direction, not warning tier. Code-derived, not a webcam measurement.",
    )
    fig.tight_layout(rect=(0, 0.16, 1, 0.94))
    save(fig, "01-head-pose-yaw-pitch")
    return fig


def classify_baseline(dx, dy):
    left_excess = -dx - GAZE_LEFT
    right_excess = dx - GAZE_RIGHT
    down_excess = dy - GAZE_DOWN
    if down_excess >= 0 and down_excess >= left_excess and down_excess >= right_excess:
        return "DOWN"
    if left_excess >= 0 and left_excess >= right_excess:
        return "LEFT"
    if right_excess >= 0:
        return "RIGHT"
    return "CENTER"


def fig_horizontal():
    fig, axes = plt.subplots(1, 2, figsize=(11.2, 4.8))

    ax = axes[0]
    xs = np.linspace(-0.20, 0.20, 401)
    labels = []
    for x in xs:
        labels.append(classify_baseline(float(x), 0.0))
    colors = {"LEFT": ORANGE, "CENTER": GREEN, "RIGHT": RED}
    for name, color in colors.items():
        mask = np.array([lab == name for lab in labels])
        ax.fill_between(xs, 0, 1, where=mask, color=color, alpha=0.35, label=name)
    ax.axvline(-GAZE_LEFT, color=ORANGE, linestyle="--", linewidth=1.3)
    ax.axvline(GAZE_RIGHT, color=RED, linestyle="--", linewidth=1.3)
    ax.axvline(0, color=BLUE, linewidth=0.8)
    ax.set_xlim(-0.20, 0.20)
    ax.set_ylim(0, 1)
    ax.set_yticks([])
    style_ax(ax, "Warning path: baseline-relative", "deltaX = fusedX − baselineX (normalized)", "Class")
    ax.legend(loc="upper center", ncol=3, fontsize=8, frameon=False)
    ax.text(-0.19, 0.12, "LEFT if deltaX ≤ −0.06", fontsize=8, color=ORANGE)
    ax.text(0.02, 0.12, "RIGHT if deltaX ≥ 0.06", fontsize=8, color=RED)

    ax = axes[1]
    fused = np.linspace(0.0, 1.0, 501)
    ax.fill_between(fused, 0, 1, where=fused < ABS_CENTER_MIN, color=ORANGE, alpha=0.35, label="LEFT: fusedX < 0.35")
    ax.fill_between(
        fused,
        0,
        1,
        where=(fused >= ABS_CENTER_MIN) & (fused <= ABS_CENTER_MAX),
        color=GREEN,
        alpha=0.35,
        label="CENTER: 0.35 ≤ fusedX ≤ 0.65",
    )
    ax.fill_between(fused, 0, 1, where=fused > ABS_CENTER_MAX, color=RED, alpha=0.30, label="RIGHT: fusedX > 0.65")
    ax.axvline(ABS_CENTER_MIN, color=ORANGE, linestyle="--")
    ax.axvline(ABS_CENTER_MAX, color=RED, linestyle="--")
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.set_yticks([])
    style_ax(ax, "Diagnostic only: absolute fusedX", "fusedNormalizedX (normalized iris ratio)", "Class")
    ax.legend(loc="upper center", fontsize=7.5, frameon=False)

    fig.suptitle(
        "Eye gaze horizontal detection",
        fontsize=14,
        color=BLUE,
        fontweight="semibold",
        x=0.01,
        ha="left",
    )
    caption(
        fig,
        "Left graph is the student-warning classifier in src/lib/face/eye-gaze-baseline.ts "
        "classifyGazeAgainstBaseline(), using EYE_GAZE_LEFT_DELTA_THRESHOLD = 0.06 and "
        "EYE_GAZE_RIGHT_DELTA_THRESHOLD = 0.06. Boundaries are inclusive. "
        "The right graph is the absolute diagnostic band in estimateEyeGaze() "
        "(EYE_GAZE_HORIZONTAL_CENTER_MIN = 0.35, MAX = 0.65). "
        "Warnings use the baseline-relative direction, not the absolute band. "
        "These values are normalized iris ratios, not degrees. Code-derived.",
    )
    fig.tight_layout(rect=(0, 0.16, 1, 0.94))
    save(fig, "02-eye-gaze-horizontal")
    return fig


def fig_vertical():
    fig, axes = plt.subplots(1, 2, figsize=(11.2, 4.8))

    ax = axes[0]
    ys = np.linspace(-0.20, 0.30, 501)
    ax.fill_between(ys, 0, 1, where=ys < GAZE_DOWN, color=GREEN, alpha=0.35, label="CENTER if deltaY < 0.10 and no lateral win")
    ax.fill_between(ys, 0, 1, where=ys >= GAZE_DOWN, color=RED, alpha=0.30, label="DOWN eligible: deltaY ≥ 0.10")
    ax.axvline(GAZE_DOWN, color=RED, linestyle="--", linewidth=1.3)
    ax.axvline(0, color=BLUE, linewidth=0.8)
    ax.set_xlim(-0.20, 0.30)
    ax.set_ylim(0, 1)
    ax.set_yticks([])
    style_ax(ax, "Warning path at deltaX = 0", "deltaY = fusedY − baselineY (normalized)", "Class")
    ax.legend(loc="upper left", fontsize=7.5, frameon=False)

    ax = axes[1]
    fused = np.linspace(0.0, 1.0, 501)
    ax.fill_between(fused, 0, 1, where=fused < ABS_DOWN, color=GREEN, alpha=0.35, label="Not DOWN: fusedY < 0.68")
    ax.fill_between(fused, 0, 1, where=fused >= ABS_DOWN, color=RED, alpha=0.30, label="DOWN: fusedY ≥ 0.68")
    ax.axvline(ABS_DOWN, color=RED, linestyle="--")
    ax.set_xlim(0, 1)
    ax.set_ylim(0, 1)
    ax.set_yticks([])
    style_ax(ax, "Diagnostic only: absolute fusedY", "fusedNormalizedY (normalized; image y increases downward)", "Class")
    ax.legend(loc="upper left", fontsize=8, frameon=False)

    fig.suptitle(
        "Eye gaze vertical detection",
        fontsize=14,
        color=BLUE,
        fontweight="semibold",
        x=0.01,
        ha="left",
    )
    caption(
        fig,
        "Warning path: src/lib/face/eye-gaze-baseline.ts. DOWN requires downExcess ≥ 0, "
        "so deltaY ≥ 0.10, and DOWN must be at least as large as the left and right excesses. "
        "The left graph holds deltaX at 0, so a lateral win cannot override DOWN. "
        "EYE_GAZE_DOWN_DELTA_THRESHOLD = 0.10. "
        "Right graph: estimateEyeGaze() uses EYE_GAZE_DOWN_THRESHOLD = 0.68 before the baseline classifier. "
        "Image y increases downward, so a larger fusedY or deltaY is downward. "
        "Normalized units, not degrees. The calibration script expects deltaY = 0.10 to stay CENTER; "
        "the source classifies deltaY ≥ 0.10 as DOWN. That mismatch was not changed. Code-derived.",
    )
    fig.tight_layout(rect=(0, 0.18, 1, 0.94))
    save(fig, "03-eye-gaze-vertical")
    return fig


def fig_zones():
    fig, ax = plt.subplots(figsize=(7.6, 6.4))
    dx = np.linspace(-0.22, 0.22, 221)
    dy = np.linspace(-0.16, 0.28, 221)
    grid = np.zeros((len(dy), len(dx)))
    code = {"CENTER": 0, "LEFT": 1, "RIGHT": 2, "DOWN": 3}
    for i, y in enumerate(dy):
        for j, x in enumerate(dx):
            grid[i, j] = code[classify_baseline(float(x), float(y))]
    cmap = ListedColormap([GREEN, ORANGE, "#D35400", RED])
    ax.pcolormesh(dx, dy, grid, cmap=cmap, shading="nearest", vmin=0, vmax=3)
    ax.axvline(-GAZE_LEFT, color="white", linestyle="--", linewidth=1)
    ax.axvline(GAZE_RIGHT, color="white", linestyle="--", linewidth=1)
    ax.axhline(GAZE_DOWN, color="white", linestyle="--", linewidth=1)
    ax.axhline(0, color=BLUE, linewidth=0.7)
    ax.axvline(0, color=BLUE, linewidth=0.7)
    ax.scatter([0], [0], color=BLUE, s=28, zorder=3, label="Example baseline (0, 0)")
    style_ax(
        ax,
        "Eye gaze detection zones after baseline lock",
        "deltaX (normalized; negative = LEFT)",
        "deltaY (normalized; positive = DOWN)",
    )
    ax.set_aspect("equal", adjustable="box")
    handles = [
        Patch(facecolor=GREEN, label="CENTER — no eye warning"),
        Patch(facecolor=ORANGE, label="LEFT — away"),
        Patch(facecolor="#D35400", label="RIGHT — away"),
        Patch(facecolor=RED, label="DOWN — away"),
    ]
    ax.legend(handles=handles, loc="upper right", fontsize=8, frameon=True)
    caption(
        fig,
        "Each cell is classified with the same comparisons as classifyGazeAgainstBaseline() "
        "in src/lib/face/eye-gaze-baseline.ts, assuming a locked baseline and a usable estimate. "
        "LEFT, RIGHT, and DOWN can start an eye-away episode. CENTER and UNKNOWN cannot. "
        "Before the baseline locks, direction is forced to UNKNOWN and no eye warning is produced. "
        "Axes are normalized deltas, not degrees. Code-derived.",
    )
    fig.tight_layout(rect=(0, 0.14, 1, 1))
    save(fig, "04-eye-gaze-zones")
    return fig


def fig_timeline():
    fig, ax = plt.subplots(figsize=(11.2, 4.8))
    ax.axvspan(0, 5, color=GREEN, alpha=0.25, label="Away, no popup yet (duration < 5 s)")
    ax.axvspan(5, 10, color=ORANGE, alpha=0.35, label="First warning (5 s ≤ duration < 10 s)")
    ax.axvspan(10, 16, color=RED, alpha=0.28, label="Prolonged warning (duration ≥ 10 s)")
    ax.axvline(5, color=ORANGE, linestyle="--", linewidth=1.3)
    ax.axvline(10, color=RED, linestyle="--", linewidth=1.3)
    ax.plot([0, 16], [1, 1], color=BLUE, linewidth=2)
    ax.scatter([5, 10], [1, 1], color=[ORANGE, RED], s=46, zorder=3)
    ax.annotate("First popup\n≥ 5 s", (5, 1.08), ha="center", fontsize=8, color=ORANGE)
    ax.annotate("Prolonged\n≥ 10 s", (10, 1.08), ha="center", fontsize=8, color=RED)
    ax.annotate("Dismiss after return: 1.5 s", (12.2, 0.55), fontsize=8, color=BLUE)
    ax.annotate("Audio cooldown: 30 s\n(shared head/eye tone)", (12.2, 0.28), fontsize=8, color=GRAY)
    ax.set_xlim(0, 16)
    ax.set_ylim(0, 1.35)
    ax.set_yticks([])
    style_ax(ax, "Warning timeline for one continuous away episode", "Episode duration (seconds)", "Warning state")
    ax.legend(loc="upper left", fontsize=8, frameon=False)
    caption(
        fig,
        "Head: src/hooks/use-head-pose-monitoring.ts uses durationMs >= HEAD_WARNING_THRESHOLD_MS (5000) "
        "and durationMs >= HEAD_PROLONGED_THRESHOLD_MS (10000). "
        "Eye: src/lib/face/eye-gaze-warning.ts uses the same 5000 ms and 10000 ms comparisons, "
        "and only for stable LEFT, RIGHT, or DOWN with confidence ≥ 0.20. "
        "CENTER and UNKNOWN do not warn. "
        "Overlay dismiss: PROCTORING_HEAD_WARNING_DISMISS_MS = 1500 in src/lib/proctoring/alert-audio.ts. "
        "Tone cooldown: PROCTORING_ALERT_AUDIO_COOLDOWN_MS = 30000. "
        "Persisted head and eye events also have a 5000 ms client cooldown. "
        "Head repeated observation: 3 qualifying episodes within 300000 ms. "
        "Debug strings in the head hook still say 20s and 30s; the comparisons use the 5 s and 10 s constants. "
        "Code-derived.",
    )
    fig.tight_layout(rect=(0, 0.18, 1, 1))
    save(fig, "05-warning-timeline")
    return fig


def fig_fusion():
    fig, ax = plt.subplots(figsize=(8.4, 6.2))
    # rows eye tier 0..2, cols head tier 0..2
    # encode overlay tier: 0 none, 1 first, 2 prolonged/combined
    tier = np.array(
        [
            [0, 1, 2],
            [1, 1, 2],
            [2, 2, 2],
        ]
    )
    cmap = ListedColormap([GREEN, ORANGE, RED])
    ax.imshow(tier, cmap=cmap, vmin=0, vmax=2, origin="lower")
    labels = [
        ["none\ntier 0", "head\ntier 1", "head\ntier 2"],
        ["eye\ntier 1", "head\ntier 1", "combined\ntier 2"],
        ["eye\ntier 2", "eye\ntier 2", "combined\ntier 2"],
    ]
    for r in range(3):
        for c in range(3):
            ax.text(c, r, labels[r][c], ha="center", va="center", fontsize=9, color="white", fontweight="semibold")
    ax.set_xticks([0, 1, 2], ["Head tier 0", "Head tier 1", "Head tier 2"])
    ax.set_yticks([0, 1, 2], ["Eye tier 0", "Eye tier 1", "Eye tier 2"])
    style_ax(ax, "Head and eye overlay fusion", "Head warning tier", "Eye warning tier")
    ax.grid(False)
    caption(
        fig,
        "Source: src/lib/proctoring/head-eye-fusion.ts resolveAttentionOverlay(). "
        "Precedence: head tier ≥ 2 and eye tier ≥ 1 → combined tier 2; "
        "else head tier ≥ 2 → head tier 2; else eye tier ≥ 2 → eye tier 2; "
        "else head tier ≥ 1 → head tier 1; else eye tier 1. "
        "One overlay is shown. Head warning is not suppressed when gaze is UNKNOWN or disagrees. "
        "Opposite directions (head LEFT with eyes RIGHT, or the reverse) set HEAD_EYE_DISAGREEMENT "
        "but do not cancel the head warning. "
        "A security banner still outranks this overlay. Code-derived.",
    )
    fig.tight_layout(rect=(0, 0.16, 1, 1))
    save(fig, "06-head-eye-fusion")
    return fig


def fig_boundaries():
    rows = [
        ("Head |angle|", "24.9°", "NORMAL", "25.0°", "Away", "25.1°", "Away"),
        ("Gaze deltaX LEFT", "−0.059", "CENTER", "−0.060", "LEFT", "−0.061", "LEFT"),
        ("Gaze deltaX RIGHT", "0.059", "CENTER", "0.060", "RIGHT", "0.061", "RIGHT"),
        ("Gaze deltaY DOWN", "0.099", "CENTER", "0.100", "DOWN", "0.101", "DOWN"),
        ("Warning duration", "4.999 s", "No popup", "5.000 s", "First warning", "5.001 s", "First warning"),
        ("Prolonged duration", "9.999 s", "First warning", "10.000 s", "Prolonged", "10.001 s", "Prolonged"),
        ("Eye confidence", "0.199", "No eye warning", "0.200", "May warn", "0.201", "May warn"),
        ("Absolute fusedX LEFT", "0.349", "LEFT", "0.350", "CENTER", "0.351", "CENTER"),
        ("Absolute fusedX RIGHT", "0.649", "CENTER", "0.650", "CENTER", "0.651", "RIGHT"),
        ("Absolute fusedY DOWN", "0.679", "Not DOWN", "0.680", "DOWN", "0.681", "DOWN"),
    ]
    fig, ax = plt.subplots(figsize=(11.4, 6.6))
    ax.axis("off")
    col_labels = [
        "Check",
        "Below",
        "Result",
        "At threshold",
        "Result",
        "Above",
        "Result",
    ]
    table = ax.table(
        cellText=rows,
        colLabels=col_labels,
        loc="center",
        cellLoc="center",
    )
    table.auto_set_font_size(False)
    table.set_fontsize(8)
    table.scale(1, 1.45)
    for (r, c), cell in table.get_celld().items():
        cell.set_edgecolor("#D5DCE3")
        if r == 0:
            cell.set_facecolor(BLUE)
            cell.get_text().set_color("white")
            cell.get_text().set_fontweight("semibold")
        elif c in (2, 4, 6):
            text = cell.get_text().get_text()
            if text in ("NORMAL", "CENTER", "No popup", "Not DOWN"):
                cell.set_facecolor("#E5F4EB")
            elif text in ("First warning", "May warn"):
                cell.set_facecolor("#FDEBD0")
            else:
                cell.set_facecolor("#F5D0CB")
        else:
            cell.set_facecolor("white" if r % 2 else LIGHT)
    ax.set_title(
        "Threshold boundary analysis — below, at, and above",
        loc="left",
        fontsize=13,
        color=BLUE,
        fontweight="semibold",
        pad=12,
    )
    caption(
        fig,
        "Head NORMAL requires a strict less-than: |angle| < 25. "
        "Baseline gaze uses inclusive excess ≥ 0, so deltaX = −0.06 is LEFT, deltaX = 0.06 is RIGHT, "
        "and deltaY = 0.10 is DOWN when deltaX is 0. "
        "Warning timers use duration ≥ 5 s and duration ≥ 10 s. "
        "Eye warning requires confidence ≥ 0.20. "
        "Absolute fusedX uses fusedX < 0.35 for LEFT and fusedX > 0.65 for RIGHT, so both 0.35 and 0.65 are CENTER. "
        "Absolute DOWN uses fusedY ≥ 0.68. "
        "Gaze rows are normalized units. Head rows are degrees. "
        "These are code evaluations, not measured webcam samples. "
        "Sources: head-pose-orientation.ts, eye-gaze-baseline.ts, eye-gaze-estimator.ts, "
        "eye-gaze-warning.ts, use-head-pose-monitoring.ts.",
    )
    fig.tight_layout(rect=(0, 0.16, 1, 1))
    save(fig, "07-threshold-boundaries")
    return fig


def cover_page(pdf):
    fig = plt.figure(figsize=(11.69, 8.27))
    fig.patch.set_facecolor("white")
    fig.text(0.07, 0.86, "CodeShield", fontsize=14, color=ORANGE, fontweight="semibold")
    fig.text(0.07, 0.76, "Head Pose and Eye Gaze\nThreshold Analysis", fontsize=28, color=BLUE, fontweight="semibold")
    fig.text(
        0.07,
        0.58,
        "Read-only extraction from the current source.\n"
        "Graphs show code-derived classification and warning rules.\n"
        "No webcam session was measured for this report.",
        fontsize=12,
        color=GRAY,
    )
    fig.text(
        0.07,
        0.38,
        "Head angle: NORMAL only if |yaw| < 25° and |pitch| < 25°.\n"
        "Warning gaze: baseline-relative deltaX ±0.06 and deltaY ≥ 0.10.\n"
        "First warning: 5 s. Prolonged warning: 10 s.\n"
        "Dismiss: 1.5 s. Shared audio cooldown: 30 s.\n"
        "Eye values are normalized iris ratios, not degrees.",
        fontsize=11,
        color="#243040",
    )
    fig.text(
        0.07,
        0.12,
        "Sources: head-pose-constants.ts, head-pose-orientation.ts,\n"
        "eye-gaze-constants.ts, eye-gaze-estimator.ts, eye-gaze-baseline.ts,\n"
        "eye-gaze-smoothing.ts, eye-gaze-warning.ts, head-eye-fusion.ts,\n"
        "alert-audio.ts, use-head-pose-monitoring.ts, use-proctoring-head-warning-ux.ts.",
        fontsize=9,
        color=GRAY,
    )
    pdf.savefig(fig, bbox_inches="tight")
    plt.close(fig)


def notes_page(pdf):
    fig = plt.figure(figsize=(11.69, 8.27))
    fig.patch.set_facecolor("white")
    fig.text(0.06, 0.92, "Calibration, confidence, and smoothing", fontsize=16, color=BLUE, fontweight="semibold")
    body = (
        "MediaPipe Face Landmarker expects 478 landmarks. Face sampling interval is 500 ms.\n"
        "An eye is unusable if width < 0.012 or height < 0.004 in normalized image units.\n"
        "Iris ratios outside [−0.15, 1.15] are rejected; usable ratios are clamped to [0, 1].\n"
        "Left and right horizontal ratios that differ by more than 0.22 force UNKNOWN.\n"
        "Absolute |yaw| ≥ 35° or |pitch| ≥ 30° forces UNKNOWN. Soft confidence reduction starts above 18°.\n"
        "Heuristic confidence below 0.20 forces UNKNOWN and cannot start an eye warning.\n"
        "\n"
        "Baseline lock needs 8 samples inside a window of 10, head orientation NORMAL,\n"
        "|yaw| ≤ 12° and |pitch| ≤ 12°, both eyes usable, and spread ≤ 0.15 on X and Y.\n"
        "The locked baseline is the median of those samples and does not move while looking away.\n"
        "Before lock, gaze direction is UNKNOWN and does not warn.\n"
        "\n"
        "Smoothing uses a window of 5 samples and needs 3 agreeing samples to change the stable direction.\n"
        "A direction change starts a new episode, so LEFT then RIGHT does not add the two durations.\n"
        "\n"
        "Code-derived versus measured: every threshold in this report was read from source.\n"
        "No live camera angles, iris ratios, or warning times were recorded.\n"
        "The existing calibration test expects a +0.10 downward delta to remain CENTER.\n"
        "classifyGazeAgainstBaseline() treats deltaY ≥ 0.10 as DOWN. The test was not changed.\n"
        "Debug log strings in the head-pose hook say 20s and 30s; the warning comparisons use 5 s and 10 s."
    )
    fig.text(0.06, 0.86, body, fontsize=10.5, color="#243040", va="top", linespacing=1.45)
    pdf.savefig(fig, bbox_inches="tight")
    plt.close(fig)


def main():
    plt.rcParams.update(
        {
            "font.family": "DejaVu Sans",
            "axes.titlesize": 12,
            "figure.facecolor": "white",
            "savefig.facecolor": "white",
        }
    )
    figures = [
        fig_head_pose(),
        fig_horizontal(),
        fig_vertical(),
        fig_zones(),
        fig_timeline(),
        fig_fusion(),
        fig_boundaries(),
    ]
    pdf_path = OUT / "CodeShield-Head-Pose-Eye-Gaze-Threshold-Analysis.pdf"
    with PdfPages(pdf_path) as pdf:
        cover_page(pdf)
        notes_page(pdf)
        for fig in figures:
            pdf.savefig(fig, bbox_inches="tight")
            plt.close(fig)
    print(f"Wrote {pdf_path}")
    for path in sorted(PNG.glob("*.png")):
        print(path.name)
    for path in sorted(SVG.glob("*.svg")):
        print(path.name)


if __name__ == "__main__":
    main()
