# Add a `step` constraint to `click.IntRange`

## Background

`click.IntRange` restricts an integer option or argument to a range, optionally clamping
out-of-range values. CLI authors often also need values on a fixed grid (for example port
blocks, page sizes or percentages in steps of 5). Today they must write a custom callback.
Add a `step` parameter so `IntRange` can enforce this directly.

## Required behaviour

1. `click.IntRange` accepts a new keyword argument `step` (default `None`). With `step=None`
   the type behaves exactly as it does today.
2. A value is *aligned* when `(value - anchor) % step == 0`, where the anchor is `min` if `min`
   is set, otherwise `0`.
3. The range check runs first. An out-of-range value (with `clamp=False`) fails with the existing
   range error, whose range description now includes the step, e.g.
   `12 is not in the range 0<=x<=10, step 5.`
4. An in-range value that is not aligned fails with a usage error (exit code 2) whose message is
   exactly `{value} is not aligned to step {step} starting at {anchor}.`, for example
   `17 is not aligned to step 5 starting at 0.`
5. With `clamp=True`, an out-of-range value is first clamped as today; if the clamped value is not
   aligned it moves to the nearest aligned value *inside* the range (downwards when clamped at the
   upper bound, upwards when clamped at the lower bound). Example: `IntRange(0, 10, step=4,
   clamp=True)` turns `12` and `100` into `8`, and `-3` into `0`;
   `IntRange(1, 10, min_open=True, step=4, clamp=True)` turns `-5` into `5`.
6. `clamp=True` does not rescue an in-range value that is not aligned: it fails as in item 4.
7. When `step` is set, the range description used in help output and in `repr()` gains the suffix
   `, step {step}`: help shows `[0<=x<=100, step 5]` and
   `repr(IntRange(0, 100, step=5)) == "<IntRange 0<=x<=100, step 5>"`.

## Public API

```python
click.IntRange(min=None, max=None, min_open=False, max_open=False, clamp=False, step=None)
```

`step` must be a positive `int`. Anything else (`0`, negative numbers, floats such as `1.5`,
or booleans such as `True`) raises `ValueError("'step' must be a positive integer.")` when the
`IntRange` is constructed.

## Edge cases

- `step=1` accepts every integer in the range.
- Negative values are aligned relative to the anchor, e.g. with no `min` and `step=3`, `-3` is valid
  and `4` is not.
- `min_open=True` does not change the anchor (still `min`).

## Unchanged behaviour

- `IntRange` without `step`: conversion, errors, clamping, help text and `repr` are unchanged.
- `FloatRange` is unchanged and does not gain a `step` parameter.
- `IntRange.to_info_dict()` is unchanged.

## Constraints

- Do not add dependencies and do not modify existing tests.
- Keep the change backwards compatible.
