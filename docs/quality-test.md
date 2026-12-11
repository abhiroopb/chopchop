# Quality test

How Chop Chop's recipe rewrites were graded, and what each round fixed. The short version is in the [README](../README.md#how-good-is-it).

Fifty real recipes from 29 sites, spread across cuisines, baking and cooking, metric and imperial, and short and long
recipes. Claude Haiku 5.5 grades each rewrite against its source for amounts, steps, times and temperatures, and
clarity (1 to 5 each). With `--sonnet`, Claude Sonnet 5.5 also regrades every sixth one to check the grader. A deterministic lint checks
the rendering (long steps, timers missing from timed steps, items in the pan before any step adds them).

First run, Dec 8 2026: 46 of 50 graded (two sites refused the Worker and two pages could not be read). 3 pass, 29 minor, 14 fail. Mean scores: amounts
3.5, steps 3.7, times and temperatures 3.8, clarity 3.0. The run cost $0.97. The failures it found (a 480-minute soak
timer, cups converted to grams, a dropped "optional", a stock used twice) are fixed in the rewrite prompt and the
validator, and the grader was tightened after it marked the app's own amount chips as clarity problems.

Second run, Dec 9 2026, after those fixes, with Haiku grading alone: 45 of 50 graded (four pages refused the Worker
and one could not be read). 12 pass, 26 minor, 7 fail. Mean scores: amounts 4.0, steps 4.1, times and temperatures
4.2, clarity 3.5. The imports and grading cost $0.99. The seven failures are a dropped oven temperature, a dropped
2-hour chill, 2/3 cup of sugar written as 2 cups, a sauce amount that differs between the list and the step, toppings
placed after the bake, a bake timer set to the short end of its range, and one grader complaint about a repeated
ingredient name.

Third run, Dec 9 2026, on those seven only. The import now catches an oven temperature the rewrite dropped (and
retries with Claude Sonnet 5.5), puts back an amount the model misread from its own ingredient line (2/3 cup read as
2), moves a timer to the long end of a range the recipe states, starts the page-text window at the recipe rather than
a reader's comment, and stops a unit repeating in a name ("5 clove garlic cloves"). Result: 2 pass, 2 minor, 3 fail.
The oven temperature, the 2/3 cup and the bake timer are fixed. The three still failing lost whole steps or split an
amount between two pizzas, which the checks do not catch yet. The rerun cost $0.19.

Fourth run, Dec 9 2026, on those three. The validator now compares step coverage: a source method step that no run
of rewrite steps carries counts as left out (storage notes, serving ideas, tips and first-person asides are never
judged). It also flags an ingredient whose step amounts add up to well under its total, converts step units before
adding them up, ignores ingredient lines that are only notes, and clears an amount the model gave a line that has
none. The Sonnet retry is told which method steps and ingredient lines the first rewrite missed, by number only. Over
the stored library this changes the verdict only on recipes with real losses. Result: Pavlova Bombs pass (Haiku
alone), pizza dough and focaccia minor. The rerun cost $0.29.
