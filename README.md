# token-hud

A Claude Code plugin that keeps usage visible under the prompt, in the footer row next to "auto mode":

`ctx █░░░░░░░ 12% │ 5-hour █░░░░░░░ 14% ~$10.3 남음 14:30↺ │ 주간 ███░░░░░ 36% │ Sonnet 5.5 │ low │ ~x0.5`

- Context window usage, 5-hour and weekly limits, as bars (updated after each turn).
- Estimated dollars left in each limit and the 5-hour reset time (local time).
- Current model, effort, and an estimated token multiplier relative to Sonnet 5.5 at medium effort.
- `/usage` hides or shows the footer entry.

The dollar figures and multipliers are rough, unofficial estimates. The Pro window sizes (about $12 per 5 hours, about $155 per week) come from one third-party measurement, and the multipliers in `hooks/register.tsx` (`EFFORT_X`, `MODEL_X`, `CAP_USD`) are guesses: edit them to match your own usage.

## Install

At the prompt of a terminal session:

```
/plugin install token-hud --marketplace ryu3548-dot/token-hud
```

From a shell:

```
claude plugin install token-hud --marketplace ryu3548-dot/token-hud
```
