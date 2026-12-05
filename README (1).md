# StudySync Backend

Node.js + Express REST API on top of the MySQL 9 `studysync` database.

## Setup (3 steps)
1. **Create the database:** open `db/studysync_setup.sql` in MySQL Workbench, run it (lightning bolt).
   Check the row counts at the bottom: 10, 10, 20, 10, 20, 3, 20, 20.
2. **Configure:** copy `.env.example` to `.env`, then put in your MySQL password.
3. **Run:** `npm install` then `npm start`. The API is at http://localhost:3000.

Sample logins (passwords are hashed in the DB): `reyes@gmail.com` / `pass12345`

## Endpoints (send `Authorization: Bearer <token>` after logging in)
| Method | Path | What it does |
|---|---|---|
| GET | /api/courses | Course list for the Register dropdown |
| POST | /api/auth/register | Create account (firstName, lastName, email, password, courseId) |
| POST | /api/auth/login | Returns a token |
| GET | /api/me | Current student and course |
| GET | /api/subjects/available | Subjects offered by my course |
| GET / POST | /api/my-subjects | My registered subjects / register one |
| DELETE | /api/my-subjects/:id | Drop subject (blocked while it has tasks) |
| GET / POST | /api/tasks | List (filters: subject, status, search) / create task |
| PATCH | /api/tasks/:id/status | Pending / In Progress / Completed |
| DELETE | /api/tasks/:id | Delete task (reminders cascade) |
| GET / POST | /api/tasks/:id/reminders | List / add reminder |
| DELETE | /api/reminders/:id | Delete reminder |
| POST | /api/reminders/check | Reminders now due, marked as sent |
| GET | /api/dashboard | Pending / In Progress / Completed / Overdue counts, per-subject progress |

## Rules enforced
Unique email, hashed passwords, students only see their own data, only subjects of their own course,
due date after now, reminder between task creation and due date, no dropping a subject that has tasks,
deleting a task deletes its reminders.

## What changed in the SQL vs. the original
Database name `studysync`, `Is_Sent` is TINYINT 0/1, `Due_Date > Date_Created`, `Date_Registered`
defaults to today, explicit `ON DELETE RESTRICT`, hashed passwords, and triggers that enforce the
Reminder_Date rule. These now match the data dictionary.
