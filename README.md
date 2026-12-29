# StudySync — System Enhancements

This is an enhancement package for the existing StudySync application inspected in the `studysync` Google Drive folder. It keeps the current MySQL entities (`Course`, `Subject`, `Course_Subject`, `Student`, `Student_Subject`, `Task`, `Academic_Task`, and `Reminder`) and the established purple-and-white sidebar/card visual language. It adds no hard-coded application records; application data is read from and written to MySQL.

## Before running

1. Back up the existing `studysync` database.
2. Configure the app to use that existing database. Do **not** rerun the original `studysync_setup.sql` against an existing database: that setup script starts with `DROP DATABASE` and would erase the current data.
3. Apply `db/migration_enhancements.sql` exactly once in MySQL Workbench (or with the MySQL CLI). It is an additive migration and does not delete existing records. Existing student accounts are retained as `Approved`; new registrations default to `Pending`.
4. Create a separate administrator login using the instructions below. Admin accounts are stored separately from student accounts.

The code expects the original StudySync schema and its `Task` status IDs (1 Pending, 2 In Progress, 3 Completed). Existing foreign keys and delete restrictions remain in force.

## Run locally

```sh
cd studysync
npm install
cp .env.example .env
```

Edit `.env` with the database host, user, password, database name, a unique `TOKEN_SECRET` of at least 32 random characters, and `DB_TIME_ZONE=+08:00` for Manila. Configure your MySQL user with only the required privileges on the `studysync` schema. Keep `.env` private; do not commit it or upload it to Drive.

Set `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` in `.env` (password must be at least 12 characters), then run once:

```sh
npm run create-admin
```

Remove the `ADMIN_PASSWORD` value from the environment after provisioning. Then start StudySync:

```sh
npm start
```

Open `http://localhost:3000`. Use `/admin-login.html` for the administrator sign-in. The reminder scheduler is part of the running Node service and checks the database every 30 seconds; keep the backend process running for unattended reminder delivery. In production, run it under a process manager/service and use HTTPS behind a trusted reverse proxy.

## Implemented changes

- **Administrator role and navigation:** separate `Admin` credentials, signed role-aware access tokens, server-side account-state checks, and admin-only routes/pages.
- **Admin master files:** course and subject CRUD; course-to-subject catalog mapping CRUD; student account review and status management. Foreign keys prevent destructive deletion of records still referenced by students/tasks.
- **Student approval:** registration creates `Pending` status and returns a clear confirmation without creating a login token. Pending/rejected accounts cannot log in or use protected student APIs. Admins can Approve or Reject and see registration dates and course information.
- **Deadline reminders:** newly created tasks schedule one-day and one-hour reminders when those times are still ahead of creation. Deadline edits replace automatic reminders and preserve custom reminders. A backend worker persists due alerts in `Notification`; uniqueness on reminder ID and row locking prevent duplicate delivery. Alerts show task, subject, deadline, and message in the Reminders page.
- **Completion history:** marking a task Completed writes `Completed_At`; changing it back to Pending/In Progress clears that current-completion timestamp. The task deadline is unchanged. Completed tasks are excluded from overdue counts/reports.
- **Reports:** server-filtered student registration and uncompleted-task reports; course, subject, deadline, status, and registration date filters; print CSS removes navigation and filter controls for clean printing.
- **Task editing:** Edit opens a form for title, description, subject, and deadline. It issues `PUT /api/tasks/:id` (never an insert), retains the existing task ID, persists updates and reschedules automatic reminders.
- **Validation and access controls:** parameterized SQL, ownership checks for student task/subject/reminder APIs, separate admin/student guards, and foreign-key/duplicate error responses.

## Database additions

`db/migration_enhancements.sql` adds:

- `Student.Registered_At`, `Student.Account_Status`, `Student.Verification_Reviewed_At` (old students are backfilled/kept as Approved; new rows default Pending).
- `Academic_Task.Completed_At`.
- `Reminder.Reminder_Offset_Minutes`, `Reminder.Is_Automatic`, reminder uniqueness/indexes.
- New `Admin` table for administrator credentials.
- New `Notification` table with a unique `Reminder_ID` and a cascading FK to Reminder.
- Supporting indexes for reports and scheduler lookups.

No existing student, task, subject, reminder, or course rows are removed by the migration. Course/subject deletion continues to be blocked by existing relationships when in use.

## Test plan

Run the included checks:

```sh
npm test
node --check server.js
node --check public/js/app.js
```

Then verify against your running MySQL database:

1. **Approval:** register a new student, confirm their status is Pending, confirm login is denied with the pending message, approve via Admin Dashboard, then sign in as that student. Also reject a test registration and confirm login stays denied.
2. **Master records:** add/edit a test course, subject, and course-subject link. Confirm they appear in registration/catalog lists. Delete unused test records; confirm referenced records are protected by the database.
3. **Task edit:** edit an existing task and confirm its `Academic_Task_ID` is unchanged in MySQL; update subject/title/description/deadline and confirm the dashboard reflects the edit. Verify reminders for the new deadline.
4. **Completion:** complete a task before its deadline. Check `Completed_At` in `Academic_Task`, the timestamp in task details, and dashboard counts. Confirm its deadline stays unchanged and it is not overdue. Change status back and confirm the timestamp clears.
5. **Automatic alerts:** create tasks with deadlines more than 24 hours away and within 24 hours but more than an hour away. Confirm Reminder rows are created at deadline minus 24 hours / one hour. Keep the server running through the scheduled times and verify one Notification per Reminder in the student UI/database. Restarting/re-polling must not duplicate notifications.
6. **Reports/printing:** filter registration dates and uncompleted tasks by course, subject, deadline and state; compare with MySQL rows, and use Print Report / Save to PDF.
7. **Permissions:** with a student token, try `/api/admin/courses` and confirm HTTP 403. With no/invalid token, confirm protected API routes return HTTP 401.

## Validation performed here / remaining integration

The source files pass Node syntax checks; the included password/token tests and anonymous-access API tests pass. Dependency install completed with no reported vulnerabilities. A live MySQL server/credentials were not available in this workspace, so this delivery has **not** run the migration or exercised database CRUD against your actual database. Apply the migration on a backup/staging copy first, then run the end-to-end checks above before production deployment. The app provides in-site notifications only; email/SMS delivery is not configured or required by this implementation.
