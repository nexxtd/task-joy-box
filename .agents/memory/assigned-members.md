# Task Joy Box — Assigned Member Policy ("Assigned to")

This document reverses the earlier decision to remove inline "Assigned to" UI from task and note rows.

## Specification
- **Row placement**: Show the assigned member control directly next to the expand chevron arrow on task and note rows across all views (`Tasks`, `Notes`, `Projects` Board & List, `NoteRow`, `TaskCard`, and Table View).
- **Interactive popup**: Clicking the assigned member control opens a tag-editor-style popup (`src/components/shared/AssigneeModal.tsx`) where users can toggle assigned project members or invite a new project member.
- **Project membership constraint**: Only members belonging to the item's project can be assigned. Unassigned or personal items outside a project cannot be assigned to arbitrary users.
- **Removal & leave cleanup**: When a member leaves or is removed from a project, their user ID is stripped from all task and note assignments in that project on both the client (`Projects.tsx`) and server snapshots (`server/routes/projects.ts`).

