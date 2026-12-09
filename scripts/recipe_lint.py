"""Design-rendering lint for one imported recipe: the checks a screenshot would catch, run on the JSON.

Each check returns short plain findings. Limits come from the cook screen on a 412 px phone:
a step card holds about 260 characters before it scrolls, and a title wraps past 3 lines at about 70.
"""
from __future__ import annotations

import re

STEP_CHARS = 260
TITLE_CHARS = 70
NAME_CHARS = 40
TIME_RE = re.compile(r"\b(\d+)\s*(?:to|-|–)?\s*(\d+)?\s*(min|minute|minutes|hour|hours|hr|hrs)\b", re.I)
ENTITY_RE = re.compile(r"&(?:#\d+|[a-z]+);|<[a-z/][^>]*>", re.I)


def lint(recipe: dict) -> list[str]:
    out: list[str] = []
    title = recipe.get("title") or ""
    if not title.strip():
        out.append("no title")
    elif len(title) > TITLE_CHARS:
        out.append(f"title is {len(title)} characters")
    ings = recipe.get("ingredients") or []
    steps = recipe.get("steps") or []
    if not ings:
        out.append("no ingredients")
    if not steps:
        out.append("no steps")
    ids = {i.get("id") for i in ings}
    for i in ings:
        if len(i.get("name") or "") > NAME_CHARS:
            out.append(f"ingredient name too long: {i['name'][:30]}...")
        if ENTITY_RE.search((i.get("name") or "") + (i.get("note") or "")):
            out.append(f"markup in ingredient: {i.get('name')}")
    seen: set[str] = set()
    for s in steps:
        n = s.get("n")
        text = s.get("text") or ""
        plain = re.sub(r"\{([\w-]+)\}", lambda m: m.group(1), text)
        if not text.strip():
            out.append(f"step {n} is empty")
        if len(plain) > STEP_CHARS:
            out.append(f"step {n} is {len(plain)} characters, scrolls on a phone")
        if ENTITY_RE.search(text):
            out.append(f"step {n} has markup")
        for ref in re.findall(r"\{([\w-]+)\}", text):
            if ref not in ids:
                out.append(f"step {n} names unknown ingredient {ref}")
        for si in s.get("ingredients") or []:
            if si.get("ref") not in ids:
                out.append(f"step {n} uses unknown ingredient {si.get('ref')}")
            seen.add(si.get("ref"))
        if TIME_RE.search(plain) and not s.get("timer_sec") and not re.search(r"\b(rest|cool|chill|overnight|marinate|soak|rise|proof|refrigerat)", plain, re.I):
            out.append(f"step {n} gives a time but has no timer")
        dish = s.get("dish_after") or {}
        early = [c for c in dish.get("contents") or [] if c in ids and c not in seen]
        if early:
            out.append(f"step {n} shows {', '.join(early[:3])} in the {dish.get('vessel') or 'dish'} before any step adds it")
    v = recipe.get("validation") or {}
    for key, label in (("missing", "ingredient in no step"), ("unplaced", "amount in no step")):
        for x in v.get(key) or []:
            out.append(f"{label}: {x.get('name') if isinstance(x, dict) else x}")
    return out
