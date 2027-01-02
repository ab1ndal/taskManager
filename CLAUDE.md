# Claude Code Instructions

This repository builds a household and work app (tasks, groceries, money) accessible anywhere using:

Next.js 16
TypeScript
Tailwind
Supabase
Vercel

The system supports two workspace types by default:

Household
Work

## Required Reading

Before implementing features:

Read docs/product.md for product requirements.

Read docs/db.md when working with database schema, RLS, or queries.

Read docs/workflow.md for development workflow rules.

Read docs/ios.md when working on the installed iPhone app, standalone behaviour, or narrow-screen layout.

Read docs/reminders.md when working on reminders or push notifications.

Search tasks/lessons.md for the area you are changing; it holds this project's known traps.

## Working Style

This repo uses pstack. Before any task that changes code, read ~/.claude/skills/poteto-mode/SKILL.md and follow it, including the skills and playbooks it points to. pstack skills are hidden from the skill list, so open their SKILL.md files directly.

Skip it for questions, lookups, and one-line edits. If pstack is not installed on this machine, work normally.

## Core Product Rules

Visibility
Users only see tasks that are assigned to them via task_assignments.
Groceries and money are shared with every member of the household workspace instead.

Priority
Priority ordering is per user using task_assignments.member_sort_key.
Shared tasks may have different priority for different users.

Updates
Updates are text only. Speech to text is allowed at input time.
Audio must never be stored.

Subtasks
Subtasks are tasks with parent_task_id.

Recurring
A recurring task is one permanent task that reactivates at each occurrence. It never creates new task rows.
