"""Feature tests for: IntRange gains a ``step`` constraint.

Every test in this file must FAIL on the untouched baseline commit and PASS once
the feature described in instruction.md is implemented.
"""

import pytest

import click
from click.testing import CliRunner


def _cli(range_type):
    @click.command()
    @click.option("--n", type=range_type, required=True)
    def cli(n):
        click.echo(f"n={n}")

    return cli


def test_step_accepts_aligned_value():
    result = CliRunner().invoke(_cli(click.IntRange(0, 100, step=5)), ["--n", "15"])
    assert result.exit_code == 0, result.output
    assert result.output == "n=15\n"


def test_step_rejects_unaligned_value_with_message():
    result = CliRunner().invoke(_cli(click.IntRange(0, 100, step=5)), ["--n", "17"])
    assert result.exit_code == 2
    assert "17 is not aligned to step 5 starting at 0." in result.output


def test_step_is_anchored_at_min():
    cli = _cli(click.IntRange(min=3, step=4))
    ok = CliRunner().invoke(cli, ["--n", "7"])
    assert ok.exit_code == 0, ok.output
    assert ok.output == "n=7\n"

    bad = CliRunner().invoke(cli, ["--n", "8"])
    assert bad.exit_code == 2
    assert "8 is not aligned to step 4 starting at 3." in bad.output


def test_step_is_anchored_at_zero_without_min():
    cli = _cli(click.IntRange(max=10, step=3))
    ok = CliRunner().invoke(cli, ["--n", "-3"])
    assert ok.exit_code == 0, ok.output
    assert ok.output == "n=-3\n"

    bad = CliRunner().invoke(cli, ["--n", "4"])
    assert bad.exit_code == 2
    assert "4 is not aligned to step 3 starting at 0." in bad.output


def test_out_of_range_error_is_reported_before_step_error():
    result = CliRunner().invoke(_cli(click.IntRange(0, 10, step=5)), ["--n", "12"])
    assert result.exit_code == 2
    assert "12 is not in the range 0<=x<=10, step 5." in result.output


@pytest.mark.parametrize(
    ("value", "expected"),
    [("12", 8), ("-3", 0), ("100", 8)],
)
def test_clamp_moves_to_nearest_aligned_value_inside_range(value, expected):
    cli = _cli(click.IntRange(0, 10, step=4, clamp=True))
    result = CliRunner().invoke(cli, ["--n", value])
    assert result.exit_code == 0, result.output
    assert result.output == f"n={expected}\n"


def test_clamp_does_not_rescue_unaligned_in_range_value():
    cli = _cli(click.IntRange(0, 10, step=4, clamp=True))
    result = CliRunner().invoke(cli, ["--n", "5"])
    assert result.exit_code == 2
    assert "5 is not aligned to step 4 starting at 0." in result.output


@pytest.mark.parametrize("bad_step", [0, -2, 1.5, True])
def test_invalid_step_raises_value_error(bad_step):
    with pytest.raises(ValueError, match="'step' must be a positive integer."):
        click.IntRange(0, 10, step=bad_step)


def test_help_shows_step():
    result = CliRunner().invoke(_cli(click.IntRange(0, 100, step=5)), ["--help"])
    assert result.exit_code == 0
    assert "0<=x<=100, step 5" in result.output


def test_repr_includes_step():
    assert repr(click.IntRange(0, 100, step=5)) == "<IntRange 0<=x<=100, step 5>"


def test_step_of_one_accepts_every_integer():
    result = CliRunner().invoke(_cli(click.IntRange(0, 10, step=1)), ["--n", "7"])
    assert result.exit_code == 0, result.output
    assert result.output == "n=7\n"


def test_clamp_up_from_open_min_moves_to_next_aligned_value():
    cli = _cli(click.IntRange(1, 10, min_open=True, step=4, clamp=True))
    result = CliRunner().invoke(cli, ["--n", "-5"])
    assert result.exit_code == 0, result.output
    assert result.output == "n=5\n"


# Behaviour that must stay unchanged when ``step`` is not used. These pass on the
# baseline too, so TaskOS records them as PASS_TO_PASS rather than FAIL_TO_PASS.
def test_without_step_behaviour_is_unchanged():
    cli = _cli(click.IntRange(0, 10))
    result = CliRunner().invoke(cli, ["--n", "7"])
    assert result.exit_code == 0, result.output
    assert result.output == "n=7\n"
    help_result = CliRunner().invoke(cli, ["--help"])
    assert "0<=x<=10" in help_result.output
    assert "step" not in help_result.output
