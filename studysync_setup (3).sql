-- ============================================================
-- (Updated to match StudySync_Data_Dictionary: db name, TINYINT Is_Sent, hashed passwords, rules)
-- StudySync: Student Academic Task & Deadline Tracking System
-- MySQL 9 setup script: database, tables and sample data
-- Paste the whole script and run it (Workbench: lightning bolt).
-- WARNING: it drops and recreates the studysync database.
-- ============================================================

DROP DATABASE IF EXISTS studysync;
CREATE DATABASE studysync;
USE studysync;

-- ---------------- TABLES ----------------

CREATE TABLE Course (
  Course_ID INT AUTO_INCREMENT PRIMARY KEY,
  Course_Code VARCHAR(20) NOT NULL UNIQUE,
  Course_Name VARCHAR(100) NOT NULL
) ENGINE=InnoDB;

CREATE TABLE Subject (
  Subject_ID INT AUTO_INCREMENT PRIMARY KEY,
  Subject_Code VARCHAR(20) NOT NULL UNIQUE,
  Subject_Name VARCHAR(100) NOT NULL,
  Units INT NOT NULL CHECK (Units > 0)
) ENGINE=InnoDB;

CREATE TABLE Course_Subject (
  Course_Subject_ID INT AUTO_INCREMENT PRIMARY KEY,
  Course_ID INT NOT NULL,
  Subject_ID INT NOT NULL,
  Subject_Type VARCHAR(30) NOT NULL
    CHECK (Subject_Type IN ('Major','Minor','General Education','Elective')),
  UNIQUE (Course_ID, Subject_ID),
  FOREIGN KEY (Course_ID) REFERENCES Course(Course_ID) ON DELETE RESTRICT,
  FOREIGN KEY (Subject_ID) REFERENCES Subject(Subject_ID) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE Student (
  Student_ID INT AUTO_INCREMENT PRIMARY KEY,
  Student_FirstName VARCHAR(50) NOT NULL,
  Student_LastName VARCHAR(50) NOT NULL,
  Email VARCHAR(100) NOT NULL UNIQUE,
  Password VARCHAR(255) NOT NULL,
  Course_ID INT NOT NULL,
  FOREIGN KEY (Course_ID) REFERENCES Course(Course_ID) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE Student_Subject (
  Student_Subject_ID INT AUTO_INCREMENT PRIMARY KEY,
  Student_ID INT NOT NULL,
  Course_Subject_ID INT NOT NULL,
  Date_Registered DATE NOT NULL DEFAULT (CURRENT_DATE),
  UNIQUE (Student_ID, Course_Subject_ID),
  FOREIGN KEY (Student_ID) REFERENCES Student(Student_ID) ON DELETE RESTRICT,
  FOREIGN KEY (Course_Subject_ID) REFERENCES Course_Subject(Course_Subject_ID) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE Task (
  Task_ID INT AUTO_INCREMENT PRIMARY KEY,
  Task_Status VARCHAR(30) NOT NULL UNIQUE
    CHECK (Task_Status IN ('Pending','In Progress','Completed'))
) ENGINE=InnoDB;

CREATE TABLE Academic_Task (
  Academic_Task_ID INT AUTO_INCREMENT PRIMARY KEY,
  Student_Subject_ID INT NOT NULL,
  Task_ID INT NOT NULL DEFAULT 1,
  Task_Title VARCHAR(150) NOT NULL,
  Task_Description VARCHAR(255) NULL,
  Date_Created DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  Due_Date DATETIME NOT NULL,
  CHECK (Due_Date > Date_Created),
  FOREIGN KEY (Student_Subject_ID) REFERENCES Student_Subject(Student_Subject_ID) ON DELETE RESTRICT,
  FOREIGN KEY (Task_ID) REFERENCES Task(Task_ID) ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE Reminder (
  Reminder_ID INT AUTO_INCREMENT PRIMARY KEY,
  Academic_Task_ID INT NOT NULL,
  Reminder_Date DATETIME NOT NULL,
  Reminder_Message VARCHAR(255) NULL,
  Is_Sent TINYINT NOT NULL DEFAULT 0
    CHECK (Is_Sent IN (0,1)),
  FOREIGN KEY (Academic_Task_ID) REFERENCES Academic_Task(Academic_Task_ID)
    ON DELETE CASCADE
) ENGINE=InnoDB;

-- ---------------- SAMPLE DATA ----------------

INSERT INTO Course VALUES
(1, 'BSIT', 'Bachelor of Science in Information Technology'),
(2, 'BSCS', 'Bachelor of Science in Computer Science'),
(3, 'BSIS', 'Bachelor of Science in Information Systems'),
(4, 'BSA', 'Bachelor of Science in Accountancy'),
(5, 'BSBA', 'Bachelor of Science in Business Administration'),
(6, 'BSED', 'Bachelor of Secondary Education'),
(7, 'BSES', 'Bachelor of Science in Environmental Science'),
(8, 'BSN', 'Bachelor of Science in Nursing'),
(9, 'BSTM', 'Bachelor of Science in Tourism Management'),
(10, 'BSECE', 'Bachelor of Science in Electronics Engineering');

INSERT INTO Subject VALUES
(1, 'IT211', 'Intro to Human-Computer Interaction', 3),
(2, 'IT212', 'Fundamental of Database System', 3),
(3, 'IT213', 'Platform Technologies', 3),
(4, 'IT214', 'Object-Oriented Programming', 3),
(5, 'IT215', 'Accounting Principles', 3),
(6, 'GE101', 'Environmental Science', 3),
(7, 'GE102', 'Mathematics in the Modern World', 3),
(8, 'GE103', 'Ethics', 3),
(9, 'GE104', 'Science, Technology and Society', 2),
(10, 'PATHFIT3', 'Physical Activity Towards Health and Fitness', 3);

INSERT INTO Course_Subject VALUES
(1, 1, 1, 'Major'),
(2, 1, 2, 'Major'),
(3, 2, 3, 'Major'),
(4, 2, 4, 'Major'),
(5, 3, 1, 'Elective'),
(6, 3, 4, 'Major'),
(7, 4, 5, 'Major'),
(8, 4, 7, 'General Education'),
(9, 5, 5, 'Minor'),
(10, 5, 7, 'General Education'),
(11, 6, 6, 'Minor'),
(12, 6, 8, 'General Education'),
(13, 7, 6, 'General Education'),
(14, 7, 9, 'Elective'),
(15, 8, 8, 'General Education'),
(16, 8, 10, 'General Education'),
(17, 9, 9, 'Elective'),
(18, 9, 10, 'General Education'),
(19, 10, 1, 'Elective'),
(20, 10, 7, 'General Education');

INSERT INTO Student VALUES
(1, 'Ana', 'Reyes', 'reyes@gmail.com', '54f10fbf730b5753b09c9af119070e1f:5373c51efb384a632f6fb84733cb8d7f59fcb369abcc44e67c36f129d12ae63f6c5ae772b41ee54450c83590bededfc9cd4edab3b35f06154e600ba0ba755974', 1),
(2, 'Mark', 'Santos', 'santos@gmail.com', '67c8b292a3388785f5e219b42da6fc79:94fb36686fbe22e45912fdfc8cd7178a35136e9f71231dee75fe57f778fc1136b050e582028445c00b04ee6be4bc514c78d585be741292be46a6c987482f9b0f', 2),
(3, 'Leah', 'Cruz', 'cruz@gmail.com', '1d9c89cc2e40af9b2f84edd0140e4fe7:d0b74d47a6652bd16f73de2d69bdd40f54a0fe3db19d915fafd576df1a1359f5803a5bd9f6634e3fed410f7ed054eb681f7d6028345472a6db59deee4512a41e', 3),
(4, 'John', 'Garcia', 'garcia@gmail.com', '73e63ac6f63091a1e709690e6b7369c4:34ff419314a371e6bab39ed92e1686640ff34720c7d761aba50515d639594aedaf401af35a04532d36b05704ede8be88dd82f3b865883e7a5ec7f54edfffbbf1', 4),
(5, 'Mika', 'Ramos', 'ramos@gmail.com', 'ba5ef9c788039624b9e3593166a2ffc5:c1abec48e0026fb65285a44c406672431c7645b67cfabd8627ffc9c73028dee0d06cc4caaac8a8ec5044613276f4a0d4213338c7f8d5b3b5fd352c0b3c76c32d', 5),
(6, 'Carlo', 'Dela Pena', 'delapena@gmail.com', '367701a6b3f84b76b8f29a04d4470ba9:9f9c03957a47a94ade8caafd30c8200a27a05ca88d4dfd328b56bcf42aff2145a6b246416ddcc9e0aefea4e6c403a3e3cc3de9f7f1453d69dbbb742e143054b4', 6),
(7, 'Sofia', 'Lim', 'lim@gmail.com', 'd90d16d1c2dd3cd09a7ed6a7808f0dbf:1e46f14409fc3c49a9c3a45221cbe9da1acaf8d6879a586ea0aad161a6c374b0160862c8b22b9d12c8650673d837588630e4103b5b74667f07cb3f7e0966e933', 7),
(8, 'Paolo', 'Torres', 'torres@gmail.com', '7db616910172a72c9b3e6cb24ee5ce6b:ba5582ebd2fe404ec223f3002506619751f27ff786faee9be3931015b96203104f350da659fac2e87a8ec0c5225725ca5f320280313e7439690c5df8c0c814fe', 8),
(9, 'Nina', 'Flores', 'flores@gmail.com', 'f01d21744e66fd0533c1a1d462154785:481827ca25266918523d8928fd1cb63537f6d825adc5aa80466e7a14e343070861718febbacd1a5e76e7559573f451b5d4f24561846ac62535d58a5356b9cdd6', 9),
(10, 'Ethan', 'Tan', 'tan@gmail.com', 'e3cf4cdda43831b7de6863de630f3159:8e3e00df7912b50a72e571158aeb633466a368184da7f8cf6df275e57106ac21455075a8db82098384d19e00383310540ca6f3d1b9852d3b4fa795a39309454b', 10);

INSERT INTO Student_Subject VALUES
(1, 1, 1, '2026-08-10'),
(2, 1, 2, '2026-08-10'),
(3, 3, 5, '2026-08-10'),
(4, 2, 3, '2026-08-10'),
(5, 10, 20, '2026-08-10'),
(6, 2, 4, '2026-08-11'),
(7, 3, 6, '2026-08-11'),
(8, 4, 7, '2026-08-11'),
(9, 5, 9, '2026-08-11'),
(10, 6, 11, '2026-08-11'),
(11, 7, 13, '2026-08-12'),
(12, 4, 8, '2026-08-12'),
(13, 5, 10, '2026-08-12'),
(14, 6, 12, '2026-08-12'),
(15, 8, 15, '2026-08-12'),
(16, 7, 14, '2026-08-13'),
(17, 9, 17, '2026-08-13'),
(18, 8, 16, '2026-08-13'),
(19, 9, 18, '2026-08-13'),
(20, 10, 19, '2026-08-13');

INSERT INTO Task VALUES
(1, 'Pending'),
(2, 'In Progress'),
(3, 'Completed');

INSERT INTO Academic_Task VALUES
(1, 1, 1, 'Usability evaluation - Assignment #1', 'Assignment activity on usability evaluation for IT211.', '2026-10-01 09:00:00', '2026-10-11 23:59:00'),
(2, 2, 2, 'Entity-relationship modeling - Quiz #2', 'Quiz activity on entity-relationship modeling for IT212.', '2026-10-01 10:00:00', '2026-10-12 23:59:00'),
(3, 3, 3, 'Entity-relationship modeling - Exam #2', 'Exam activity on entity-relationship modeling for IT212.', '2026-10-01 11:00:00', '2026-10-13 23:59:00'),
(4, 4, 1, 'Operating system fundamentals - Project #3', 'Project activity on operating system fundamentals for IT213.', '2026-10-01 12:00:00', '2026-10-14 23:59:00'),
(5, 5, 2, 'Operating system fundamentals - Reading #5', 'Reading activity on operating system fundamentals for IT213.', '2026-10-01 13:00:00', '2026-10-15 23:59:00'),
(6, 6, 3, 'Classes and objects - Assignment #2', 'Assignment activity on classes and objects for IT214.', '2026-10-01 14:00:00', '2026-10-16 23:59:00'),
(7, 7, 1, 'Classes and objects - Quiz #1', 'Quiz activity on classes and objects for IT214.', '2026-10-01 15:00:00', '2026-10-17 23:59:00'),
(8, 8, 2, 'Accounting equation - Exam #1', 'Exam activity on accounting equation for IT215.', '2026-10-01 16:00:00', '2026-10-18 23:59:00'),
(9, 9, 3, 'Accounting equation - Project #2', 'Project activity on accounting equation for IT215.', '2026-10-01 17:00:00', '2026-10-19 23:59:00'),
(10, 10, 1, 'Ecosystem conservation - Reading #3', 'Reading activity on ecosystem conservation for GE101.', '2026-10-01 18:00:00', '2026-10-10 23:59:00'),
(11, 11, 2, 'Ecosystem conservation - Assignment #3', 'Assignment activity on ecosystem conservation for GE101.', '2026-10-01 19:00:00', '2026-10-11 23:59:00'),
(12, 12, 3, 'Mathematical patterns - Quiz #1', 'Quiz activity on mathematical patterns for GE102.', '2026-10-01 20:00:00', '2026-10-12 23:59:00'),
(13, 13, 1, 'Mathematical patterns - Exam #5', 'Exam activity on mathematical patterns for GE102.', '2026-10-01 21:00:00', '2026-10-13 23:59:00'),
(14, 14, 2, 'Ethical decision-making - Project #7', 'Project activity on ethical decision-making for GE103.', '2026-10-01 22:00:00', '2026-10-14 23:59:00'),
(15, 15, 3, 'Ethical decision-making - Reading #2', 'Reading activity on ethical decision-making for GE103.', '2026-10-01 23:00:00', '2026-10-15 23:59:00'),
(16, 16, 1, 'Technology and society - Assignment #5', 'Assignment activity on technology and society for GE104.', '2026-10-02 00:00:00', '2026-10-16 23:59:00'),
(17, 17, 2, 'Technology and society - Quiz #2', 'Quiz activity on technology and society for GE104.', '2026-10-02 01:00:00', '2026-10-17 23:59:00'),
(18, 18, 3, 'Physical fitness planning - Exam #18', 'Exam activity on physical fitness planning for PATHFIT3.', '2026-10-02 02:00:00', '2026-10-18 23:59:00'),
(19, 19, 1, 'Physical fitness planning - Project', 'Project activity on physical fitness planning for PATHFIT3.', '2026-10-02 03:00:00', '2026-10-19 23:59:00'),
(20, 20, 2, 'Usability evaluation - Reading', 'Reading activity on usability evaluation for IT211.', '2026-10-02 04:00:00', '2026-10-10 23:59:00');

INSERT INTO Reminder VALUES
(1, 1, '2026-10-10 23:59:00', 'Review task 1: deadline is tomorrow.', 0),
(2, 2, '2026-10-11 23:59:00', 'Review task 2: deadline is tomorrow.', 0),
(3, 3, '2026-10-12 23:59:00', 'Review task 3: deadline is tomorrow.', 0),
(4, 4, '2026-10-13 23:59:00', 'Review task 4: deadline is tomorrow.', 0),
(5, 5, '2026-10-14 23:59:00', 'Review task 5: deadline is tomorrow.', 0),
(6, 6, '2026-10-15 23:59:00', 'Review task 6: deadline is tomorrow.', 0),
(7, 7, '2026-10-16 23:59:00', 'Review task 7: deadline is tomorrow.', 0),
(8, 8, '2026-10-17 23:59:00', 'Review task 8: deadline is tomorrow.', 0),
(9, 9, '2026-10-18 23:59:00', 'Review task 9: deadline is tomorrow.', 0),
(10, 10, '2026-10-09 23:59:00', 'Review task 10: deadline is tomorrow.', 0),
(11, 11, '2026-10-10 23:59:00', 'Review task 11: deadline is tomorrow.', 0),
(12, 12, '2026-10-11 23:59:00', 'Review task 12: deadline is tomorrow.', 0),
(13, 13, '2026-10-12 23:59:00', 'Review task 13: deadline is tomorrow.', 0),
(14, 14, '2026-10-13 23:59:00', 'Review task 14: deadline is tomorrow.', 0),
(15, 15, '2026-10-14 23:59:00', 'Review task 15: deadline is tomorrow.', 0),
(16, 16, '2026-10-15 23:59:00', 'Review task 16: deadline is tomorrow.', 0),
(17, 17, '2026-10-16 23:59:00', 'Review task 17: deadline is tomorrow.', 0),
(18, 18, '2026-10-17 23:59:00', 'Review task 18: deadline is tomorrow.', 0),
(19, 19, '2026-10-18 23:59:00', 'Review task 19: deadline is tomorrow.', 0),
(20, 20, '2026-10-09 23:59:00', 'Review task 20: deadline is tomorrow.', 0);


-- ---------------- TRIGGERS ----------------
-- Reminder_Date must be between the task's Date_Created and Due_Date
DELIMITER $$
CREATE TRIGGER trg_reminder_bi BEFORE INSERT ON Reminder
FOR EACH ROW
BEGIN
  DECLARE c DATETIME; DECLARE d DATETIME;
  SELECT Date_Created, Due_Date INTO c, d FROM Academic_Task WHERE Academic_Task_ID = NEW.Academic_Task_ID;
  IF NEW.Reminder_Date < c OR NEW.Reminder_Date > d THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Reminder_Date must be between Date_Created and Due_Date';
  END IF;
END$$
CREATE TRIGGER trg_reminder_bu BEFORE UPDATE ON Reminder
FOR EACH ROW
BEGIN
  DECLARE c DATETIME; DECLARE d DATETIME;
  SELECT Date_Created, Due_Date INTO c, d FROM Academic_Task WHERE Academic_Task_ID = NEW.Academic_Task_ID;
  IF NEW.Reminder_Date < c OR NEW.Reminder_Date > d THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Reminder_Date must be between Date_Created and Due_Date';
  END IF;
END$$
DELIMITER ;

-- ---------------- VERIFY ----------------

SELECT 'Course' AS table_name, COUNT(*) AS row_count FROM Course
UNION ALL
SELECT 'Subject' AS table_name, COUNT(*) AS row_count FROM Subject
UNION ALL
SELECT 'Course_Subject' AS table_name, COUNT(*) AS row_count FROM Course_Subject
UNION ALL
SELECT 'Student' AS table_name, COUNT(*) AS row_count FROM Student
UNION ALL
SELECT 'Student_Subject' AS table_name, COUNT(*) AS row_count FROM Student_Subject
UNION ALL
SELECT 'Task' AS table_name, COUNT(*) AS row_count FROM Task
UNION ALL
SELECT 'Academic_Task' AS table_name, COUNT(*) AS row_count FROM Academic_Task
UNION ALL
SELECT 'Reminder' AS table_name, COUNT(*) AS row_count FROM Reminder;
