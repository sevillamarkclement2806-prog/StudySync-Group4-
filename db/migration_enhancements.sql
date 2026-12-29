-- StudySync additive migration (run once on the EXISTING studysync database).
-- This does not drop or replace existing student, subject, task, or reminder data.
USE studysync;

ALTER TABLE Student
  ADD COLUMN Registered_At DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN Account_Status VARCHAR(20) NOT NULL DEFAULT 'Approved',
  ADD COLUMN Verification_Reviewed_At DATETIME NULL;
-- Keep existing accounts working; only new registrations default to Pending.
ALTER TABLE Student ALTER COLUMN Account_Status SET DEFAULT 'Pending';

ALTER TABLE Academic_Task
  ADD COLUMN Completed_At DATETIME NULL;

ALTER TABLE Reminder
  ADD COLUMN Reminder_Offset_Minutes SMALLINT UNSIGNED NULL,
  ADD COLUMN Is_Automatic TINYINT(1) NOT NULL DEFAULT 0,
  ADD UNIQUE KEY uq_reminder_task_offset (Academic_Task_ID, Reminder_Offset_Minutes),
  ADD KEY idx_reminder_due_sent (Is_Sent, Reminder_Date);

CREATE TABLE Admin (
  Admin_ID INT AUTO_INCREMENT PRIMARY KEY,
  Admin_Name VARCHAR(100) NOT NULL,
  Email VARCHAR(100) NOT NULL UNIQUE,
  Password VARCHAR(255) NOT NULL,
  Is_Active TINYINT(1) NOT NULL DEFAULT 1,
  Created_At DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE Notification (
  Notification_ID BIGINT AUTO_INCREMENT PRIMARY KEY,
  Reminder_ID INT NOT NULL UNIQUE,
  Message VARCHAR(255) NOT NULL,
  Created_At DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  Is_Read TINYINT(1) NOT NULL DEFAULT 0,
  CONSTRAINT fk_notification_reminder FOREIGN KEY (Reminder_ID)
    REFERENCES Reminder(Reminder_ID) ON DELETE CASCADE,
  KEY idx_notification_created (Created_At),
  KEY idx_notification_read (Is_Read)
) ENGINE=InnoDB;

-- Supporting indexes for reports and background reminder scheduling.
CREATE INDEX idx_student_registration ON Student(Registered_At, Account_Status);
CREATE INDEX idx_task_due_status ON Academic_Task(Due_Date, Task_ID);
