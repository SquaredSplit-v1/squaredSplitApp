#!/usr/bin/env python3
"""Wire a real (phone-verified) tester into the seeded demo universe.

Creates the auth user if missing (phone confirmed — first OTP login signs
them into THIS user), joins them to demo groups, adds them as a participant
on existing group expenses, and creates fresh payer/owe/pair expenses so
their dashboard shows live balances on first login. Leaves onboarding
incomplete so the tester enters their own name at setup-profile.

Usage:
  SUPABASE_URL=https://<ref>.supabase.co \
  SUPABASE_SERVICE_ROLE_KEY=<service_role> \
  python3 scripts/wire-demo-user.py --phone +919100277698 --name "Client"
"""
import argparse
import json
import os
import random
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

random.seed(42)

DESCRIPTIONS = [
    ("Team dinner", "food"), ("Cab to office", "travel"),
    ("Coffee run", "food"), ("Weekend groceries", "groceries"),
    ("Movie tickets", "entertainment"), ("Airport drop", "travel"),
    ("Lunch split", "food"), ("Hardware store run", "shopping"),
]

GROUP_NAMES = ["Goa Trip Jan '27", "Flat 402 — Home", "Office Lunch Club"]
PAIR_COUNT = 3  # non-group friend-pair expenses


def rest(method, path, body=None, params="", tries=3):
    url = f"{os.environ['SUPABASE_URL'].rstrip('/')}/rest/v1/{path}{params}"
    headers = {
        "apikey": os.environ["SUPABASE_SERVICE_ROLE_KEY"],
        "Authorization": f"Bearer {os.environ['SUPABASE_SERVICE_ROLE_KEY']}",
        "Content-Type": "application/json",
        "Prefer": "return=representation",
    }
    data = json.dumps(body).encode() if body is not None else None
    for t in range(tries):
        try:
            req = urllib.request.Request(url, data=data, method=method, headers=headers)
            with urllib.request.urlopen(req, timeout=30) as r:
                raw = r.read()
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as e:
            if e.code < 500:
                raise
            import time
            time.sleep(2 * (t + 1))
    raise RuntimeError(f"REST {method} {path} failed after retries")


def admin_create_user(phone, name):
    body = {
        "phone": phone,
        "phone_confirm": True,
        "user_metadata": {"full_name": name},
    }
    req = urllib.request.Request(
        f"{os.environ['SUPABASE_URL'].rstrip('/')}/auth/v1/admin/users",
        data=json.dumps(body).encode(),
        method="POST",
        headers={
            "apikey": os.environ["SUPABASE_SERVICE_ROLE_KEY"],
            "Authorization": f"Bearer {os.environ['SUPABASE_SERVICE_ROLE_KEY']}",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read())["id"], True
    except urllib.error.HTTPError as e:
        if e.code == 422:  # already exists
            rows = rest("GET", "profiles", params=f"?phone=eq.{phone}&select=id")
            if rows:
                return rows[0]["id"], False
        raise


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--phone", required=True)
    ap.add_argument("--name", default="Client")
    args = ap.parse_args()
    now = datetime.now(timezone.utc)

    uid, created = admin_create_user(args.phone, args.name)
    print(f"auth user {'created' if created else 'reused'}: {uid} ({args.phone})")

    # skip if already wired
    existing_membership = rest(
        "GET", "group_members", params=f"?user_id=eq.{uid}&select=group_id&limit=1"
    )
    if existing_membership:
        print("already wired — nothing to do")
        return

    groups = {g["name"]: g["id"] for g in rest("GET", "groups?select=id,name")}
    profiles = rest("GET", "profiles?select=id,full_name,email&limit=200")
    demo_ids = [
        p["id"] for p in profiles
        if (p.get("email") or "").endswith("squaredsplit.test")
    ]

    # 1. group memberships
    joined = []
    for name in GROUP_NAMES:
        gid = groups.get(name)
        if not gid:
            continue
        rest("POST", "group_members", {
            "group_id": gid, "user_id": uid, "role": "member", "status": "active",
        })
        joined.append((name, gid))
    print("joined groups:", ", ".join(n for n, _ in joined))

    # 2. participant rows on existing group expenses
    added = 0
    for _, gid in joined:
        exps = rest("GET", "expenses", params=f"?group_id=eq.{gid}&select=id,amount&limit=100")
        for e in random.sample(exps, min(6, len(exps))):
            parts = rest("GET", "expense_participants",
                         params=f"?expense_id=eq.{e['id']}&select=id,user_id,share_amount")
            if any(p["user_id"] == uid for p in parts) or len(parts) < 1:
                continue
            share = round(e["amount"] / (len(parts) + 1), 2)
            biggest = max(parts, key=lambda p: p["share_amount"])
            rest("PATCH", "expense_participants",
                 {"share_amount": round(biggest["share_amount"] - share, 2)},
                 f"?id=eq.{biggest['id']}")
            rest("POST", "expense_participants", {
                "expense_id": e["id"], "user_id": uid,
                "share_amount": share, "is_settled": random.random() < 0.15,
            })
            added += 1
    print("existing expenses wired:", added)

    # 3. new expenses — client pays (others owe), client owes, friend pairs
    def add_expense(amount, desc, cat, payer, participants, gid, days_back, due_days=None):
        base = round(amount / len(participants), 2)
        shares = [base] * len(participants)
        shares[0] = round(amount - base * (len(participants) - 1), 2)
        due = (now + timedelta(days=due_days)).date().isoformat() if due_days else None
        e = rest("POST", "expenses", {
            "amount": amount, "description": desc, "paid_by": payer,
            "group_id": gid, "split_type": "equal", "created_by": payer,
            "created_at": (now - timedelta(days=days_back)).isoformat(),
            "category": cat, "due_date": due,
        })
        eid = e[0]["id"] if isinstance(e, list) else e["id"]
        for u, sh in zip(participants, shares):
            rest("POST", "expense_participants", {
                "expense_id": eid, "user_id": u, "share_amount": sh,
                "is_settled": random.random() < 0.12,
            })

    made = 0
    for i in range(5):  # client pays — others owe them
        _, gid = random.choice(joined)
        members = [m["user_id"] for m in rest(
            "GET", "group_members", params=f"?group_id=eq.{gid}&select=user_id")]
        parts = random.sample([m for m in members if m != uid], random.randint(2, 4)) + [uid]
        d, c = random.choice(DESCRIPTIONS)
        add_expense(round(random.uniform(300, 3000), 2), d, c, uid, parts, gid, random.randint(1, 30))
        made += 1
    for i in range(3):  # client owes
        _, gid = random.choice(joined)
        members = [m["user_id"] for m in rest(
            "GET", "group_members", params=f"?group_id=eq.{gid}&select=user_id")]
        payer = random.choice([m for m in members if m != uid])
        d, c = random.choice(DESCRIPTIONS)
        add_expense(round(random.uniform(200, 1800), 2), d, c, payer, [payer, uid], gid, random.randint(1, 25))
        made += 1
    for i, days in enumerate([2, 10, 22]):  # friend pairs, one overdue
        friend = random.choice(demo_ids)
        d, c = random.choice(DESCRIPTIONS)
        add_expense(round(random.uniform(150, 1500), 2), d, c,
                    uid if i != 1 else friend, [uid, friend], None, days,
                    due_days=-5 if i == 2 else random.choice([9, 15]))
        made += 1
    print("new expenses created:", made)
    print("done — dashboard will show live balances on first login")


if __name__ == "__main__":
    main()
