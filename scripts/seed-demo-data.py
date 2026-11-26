#!/usr/bin/env python3
"""Seed the dev Supabase project with demo data.

Creates auth users (+ auto profiles via the on_auth_user_created trigger),
5 groups with overlapping memberships, and a pile of randomized expenses
(equal / exact / percentage splits) between them. Unsettled participant
rows are what the app renders as debts — the balance/friends RPCs derive
everything from expenses + expense_participants, so no settlement rows
are needed.

Usage:
  SUPABASE_URL=https://<ref>.supabase.co \
  SUPABASE_SERVICE_ROLE_KEY=<service_role> \
  python3 scripts/seed-demo-data.py

Idempotent-ish: reuses existing auth users by phone instead of failing.
"""
import json
import os
import random
import sys
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

URL = os.environ["SUPABASE_URL"].rstrip("/")
KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
random.seed(20261124)  # reproducible runs

NAMES = [
    "Aarav Sharma", "Diya Patel", "Vihaan Mehta", "Ananya Iyer", "Arjun Nair",
    "Kavya Reddy", "Rohan Gupta", "Ishita Joshi", "Aditya Verma", "Meera Krishnan",
    "Kabir Singh", "Pooja Desai", "Dev Malhotra", "Sneha Kulkarni", "Yash Bhatt",
    "Riya Menon", "Nikhil Rao", "Tara Pillai", "Om Prakash", "Laiba Khan",
]

GROUPS = [
    ("Goa Trip Jan '27", "🏖️", ["member_can_add_members", "simplify_debts"]),
    ("Flat 402 — Home", "🏠", ["member_can_edit_settings", "member_can_add_members", "member_can_send_messages"]),
    ("Startup Crew Weekends", "🍻", ["simplify_debts"]),
    ("Cricket Sundays", "🏏", ["member_can_send_messages", "admin_approval_required"]),
    ("Office Lunch Club", "🍱", ["member_can_edit_settings", "simplify_debts", "member_can_send_messages"]),
]

DESCRIPTIONS = [
    ("Dinner at Barbeque Nation", "Food"), ("Uber to airport", "Travel"),
    ("Zomato order — Friday night", "Food"), ("BigBasket weekly groceries", "Groceries"),
    ("Movie night — PVR", "Entertainment"), ("Goa hotel booking", "Travel"),
    ("Petrol top-up", "Travel"), ("Airtel broadband bill", "Utilities"),
    ("Electricity bill (BESCOM)", "Utilities"), ("Chai + samosa run", "Food"),
    ("Dominos party size", "Food"), ("BookMyShow tickets", "Entertainment"),
    ("Flipkart home supplies", "Shopping"), ("Pharmacy — first aid", "Health"),
    ("Gym month split", "Health"), ("Netflix + Spotify family plan", "Entertainment"),
    ("Groceries — DMart run", "Groceries"), ("Rapido rides", "Travel"),
    ("Team lunch — Toit", "Food"), ("Badminton court booking", "Entertainment"),
    ("Cult.fit pass", "Health"), ("Myntra order", "Shopping"),
    ("Weekend brunch — Ivy", "Food"), ("Airport cab (return)", "Travel"),
    ("House cleaning service", "Utilities"), ("Cricket ground fee", "Entertainment"),
    ("Medicines — Apollo", "Health"), ("Kirti Nagar furniture run", "Shopping"),
    ("Bowling + arcade", "Entertainment"), ("Binge food order", "Food"),
]

now = datetime.now(timezone.utc)
created_ids = {"users": [], "groups": [], "expenses": 0}


def rest(method, path, body=None, params=""):
    req = urllib.request.Request(
        f"{URL}/rest/v1/{path}{params}",
        data=json.dumps(body).encode() if body is not None else None,
        method=method,
        headers={
            "apikey": KEY, "Authorization": f"Bearer {KEY}",
            "Content-Type": "application/json", "Prefer": "return=representation",
        },
    )
    try:
        with urllib.request.urlopen(req) as r:
            data = r.read()
            return json.loads(data) if data else None
    except urllib.error.HTTPError as e:
        print(f"REST {method} {path} -> {e.code}: {e.read().decode()[:300]}")
        raise


def admin(method, path, body=None):
    req = urllib.request.Request(
        f"{URL}/auth/v1/{path}",
        data=json.dumps(body).encode() if body is not None else None,
        method=method,
        headers={"apikey": KEY, "Authorization": f"Bearer {KEY}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req) as r:
            data = r.read()
            return json.loads(data) if data else None
    except urllib.error.HTTPError as e:
        print(f"AUTH {method} {path} -> {e.code}: {e.read().decode()[:300]}")
        raise


def rand_past_days(lo, hi):
    d = random.randint(lo, hi)
    return (now - timedelta(days=d, hours=random.randint(0, 20), minutes=random.randint(0, 59)))


def make_splits(amount, user_ids, split_type):
    """Return [(user_id, share)] summing exactly to `amount` (2-decimal)."""
    n = len(user_ids)
    if split_type == "equal":
        base = round(amount / n, 2)
        shares = [base] * n
        leftover = round(amount - base * n, 2)
        shares[0] = round(shares[0] + leftover, 2)
    elif split_type == "percentage":
        weights = sorted(random.sample(range(10, 60), n), reverse=True)
        total = sum(weights)
        shares = [round(amount * w / total, 2) for w in weights]
        shares[0] = round(amount - sum(shares[1:]), 2)
    else:  # exact
        cuts = sorted(random.sample(range(1, int(amount * 100)), n - 1))
        pts = [0] + cuts + [int(amount * 100)]
        shares = [round((pts[i + 1] - pts[i]) / 100, 2) for i in range(n)]
    return list(zip(user_ids, shares))


def main():
    # 1. auth users (reuse by phone if rerun)
    print("== creating auth users ==")
    slugify = lambda n: n.lower().replace(" ", ".")
    for i, name in enumerate(NAMES, start=1):
        phone = f"+9199000000{i:02d}"  # deterministic → reruns reuse users
        email = f"{slugify(name)}@squaredsplit.test"
        try:
            res = admin("POST", "admin/users", {
                "phone": phone, "email": email,
                "phone_confirm": True, "email_confirm": True,
                "user_metadata": {"full_name": name},
            })
            uid = res["id"]
            created_ids["users"].append(uid)
        except urllib.error.HTTPError as e:
            if e.code == 422:  # already exists — resolve uid via the profile row
                rows = rest("GET", "profiles", params=f"?email=eq.{email}&select=id,phone")
                uid = rows[0]["id"]
                phone = rows[0]["phone"] or phone  # adopt the phone from the earlier run
            else:
                raise
        rest("PATCH", "profiles", {"onboarding_complete": True, "has_onboarded": True}, f"?id=eq.{uid}")
        print(f"  {name:16s} {phone} -> {uid[:8]}…")
        NAMES[i - 1] = (name, uid, phone)

    users = [(n, u, p) for n, u, p in NAMES]

    # 2. groups + memberships
    print("== creating groups ==")
    for gname, emoji, flags in GROUPS:
        size = random.randint(4, 8)
        members = random.sample(users, size)
        owner = members[0]
        g = rest("POST", "groups", {
            "name": gname, "emoji": emoji, "created_by": owner[1],
            "member_can_edit_settings": "member_can_edit_settings" in flags,
            "member_can_add_members": "member_can_add_members" in flags,
            "member_can_send_messages": "member_can_send_messages" in flags,
            "admin_approval_required": "admin_approval_required" in flags,
            "simplify_debts": "simplify_debts" in flags,
            "rules_text": f"Split everything within 7 days. Settle up every {random.choice(['Friday', 'month end', 'trip end'])}.",
        })
        gid = g[0]["id"] if isinstance(g, list) else g["id"]
        for idx, m in enumerate(members):
            rest("POST", "group_members", {
                "group_id": gid, "user_id": m[1],
                "role": "admin" if idx == 0 else "member", "status": "active",
            })
        created_ids["groups"].append((gid, gname, [m[1] for m in members]))
        print(f"  {emoji} {gname}: {len(members)} members")

    # 3. expenses
    print("== creating expenses ==")
    for gid, gname, members in created_ids["groups"]:
        n_exp = random.randint(9, 13)
        for _ in range(n_exp):
            desc, cat = random.choice(DESCRIPTIONS)
            amount = round(random.uniform(120, 4800), 2)
            payer = random.choice(members)  # members are uid strings here
            n_part = random.randint(2, min(len(members), 6))
            participants = random.sample(members, n_part)
            if payer not in participants:
                participants[0] = payer
            split_type = random.choices(["equal", "exact", "percentage"], [8, 1.5, 0.5])[0]
            due = (now + timedelta(days=random.choice([7, 14, 21, 30]))).date() if random.random() < 0.25 else None
            e = rest("POST", "expenses", {
                "amount": amount, "description": desc, "paid_by": payer,
                "group_id": gid, "split_type": split_type, "created_by": payer,
                "created_at": rand_past_days(1, 70).isoformat(),
                "category": cat,
                "due_date": due.isoformat() if due else None,
                "note": random.choice([None, None, None, "Settle via UPI preferred", "Receipt in the group chat"]),
            })
            eid = e[0]["id"] if isinstance(e, list) else e["id"]
            for uid, share in make_splits(amount, participants, split_type):
                settled = random.random() < 0.14
                rest("POST", "expense_participants", {
                    "expense_id": eid, "user_id": uid,
                    "share_amount": share, "is_settled": settled,
                })
            created_ids["expenses"] += 1

    # friend-to-friend (non-group) expenses
    for _ in range(16):
        a, b = random.sample(users, 2)
        desc, cat = random.choice(DESCRIPTIONS)
        amount = round(random.uniform(80, 2600), 2)
        payer = random.choice([a, b])
        split_type = random.choices(["equal", "exact"], [9, 1])[0]
        overdue = random.random() < 0.1
        e = rest("POST", "expenses", {
            "amount": amount, "description": desc, "paid_by": payer[1],
            "group_id": None, "split_type": split_type, "created_by": payer[1],
            "created_at": rand_past_days(1, 60).isoformat(),
            "category": cat,
            "due_date": (now - timedelta(days=random.randint(2, 12))).date().isoformat() if overdue
            else (now + timedelta(days=random.randint(5, 25))).date().isoformat() if random.random() < 0.2 else None,
        })
        eid = e[0]["id"] if isinstance(e, list) else e["id"]
        for uid, share in make_splits(amount, [a[1], b[1]], split_type):
            settled = random.random() < 0.18
            rest("POST", "expense_participants", {
                "expense_id": eid, "user_id": uid,
                "share_amount": share, "is_settled": settled,
            })
        created_ids["expenses"] += 1

    print(f"== done: {len(created_ids['users'])} users, {len(created_ids['groups'])} groups, {created_ids['expenses']} expenses ==")


if __name__ == "__main__":
    main()
