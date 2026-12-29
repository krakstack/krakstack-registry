# Switch

Pass `animated` to slide the thumb and fade the state text and track color. By default the switch changes instantly. Reduced-motion preferences and keyboard interaction keep transitions instant.

The default switch has a rectangular thumb and shows ON or OFF. Use `variant="rounded"` for a circular thumb or `showText={false}` to hide the state text on either shape. Give every switch a stable field label, even when the state text is visible.

Use `defaultChecked` for the initial state and `name` to submit the value in a form. To control the switch, pass `checked` and update it in React’s `onCheckedChange` or the Effect UI HTML `CheckedChanged` event handler (`onEmit`).

Set the language with `KrakstackProvider` or `locale`, or supply `on` and `off` strings in `labels`. Use `className` to extend the track styles or `classes` to replace the `root`, `thumb`, or `text` styles.
