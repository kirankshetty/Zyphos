import { eq } from "drizzle-orm";
import { db } from "./db";
import { users } from "@shared/schema";
import { storage } from "./storage";

export async function seedDatabase() {
  // Guard: skip entirely if any super-admin already exists (dev or prod)
  const [existingAdmin] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.role, "super-admin"))
    .limit(1);
  if (existingAdmin) return;

  await storage.createUser({
    email: "kiran.shetty@refur.app",
    password: "$2b$10$kDwAdtcFylzGZNA2n7oRC.ZQO4SMTl6FzfyzBC5EHJibaYj1vKUEC",
    firstName: "Kiran",
    lastName: "Shetty",
    role: "super-admin",
    isActive: true,
  });

  const emp1 = await storage.createEmployee({
    employeeId: "EMP001",
    firstName: "Priya",
    lastName: "Sharma",
    email: "priya.sharma@company.com",
    phone: "+91-9876543210",
    department: "Engineering",
    designation: "Senior Software Engineer",
    employmentType: "full-time",
    status: "active",
    joinDate: "2022-03-15",
    salary: "125000",
    location: "Bangalore",
  });

  const emp2 = await storage.createEmployee({
    employeeId: "EMP002",
    firstName: "Rahul",
    lastName: "Verma",
    email: "rahul.verma@company.com",
    phone: "+91-9876543211",
    department: "Product",
    designation: "Product Manager",
    employmentType: "full-time",
    status: "active",
    joinDate: "2021-08-01",
    salary: "145000",
    location: "Mumbai",
  });

  const emp3 = await storage.createEmployee({
    employeeId: "EMP003",
    firstName: "Ananya",
    lastName: "Patel",
    email: "ananya.patel@company.com",
    phone: "+91-9876543212",
    department: "Design",
    designation: "UI/UX Designer",
    employmentType: "full-time",
    status: "active",
    joinDate: "2023-01-10",
    salary: "95000",
    location: "Hyderabad",
  });

  const emp4 = await storage.createEmployee({
    employeeId: "EMP004",
    firstName: "Vikram",
    lastName: "Singh",
    email: "vikram.singh@company.com",
    phone: "+91-9876543213",
    department: "HR",
    designation: "HR Business Partner",
    employmentType: "full-time",
    status: "active",
    joinDate: "2020-11-20",
    salary: "110000",
    location: "Delhi",
  });

  const emp5 = await storage.createEmployee({
    employeeId: "EMP005",
    firstName: "Meera",
    lastName: "Iyer",
    email: "meera.iyer@company.com",
    phone: "+91-9876543214",
    department: "Finance",
    designation: "Financial Analyst",
    employmentType: "full-time",
    status: "on-leave",
    joinDate: "2022-06-05",
    salary: "105000",
    location: "Chennai",
  });

  await storage.createLeaveRequest({
    employeeId: emp1.id,
    leaveType: "casual",
    startDate: "2026-03-10",
    endDate: "2026-03-12",
    reason: "Family function",
    status: "approved",
  });

  await storage.createLeaveRequest({
    employeeId: emp3.id,
    leaveType: "sick",
    startDate: "2026-03-05",
    endDate: "2026-03-06",
    reason: "Fever and cold",
    status: "approved",
  });

  await storage.createLeaveRequest({
    employeeId: emp5.id,
    leaveType: "earned",
    startDate: "2026-02-25",
    endDate: "2026-03-07",
    reason: "Vacation",
    status: "pending",
  });

  await storage.createLeaveRequest({
    employeeId: emp2.id,
    leaveType: "casual",
    startDate: "2026-03-15",
    endDate: "2026-03-15",
    reason: "Personal work",
    status: "pending",
  });

  const today = "2026-02-28";
  await storage.createAttendance({ employeeId: emp1.id, date: today, checkIn: "09:05", checkOut: "18:30", status: "present", location: "Bangalore Office", hoursWorked: "9.42" });
  await storage.createAttendance({ employeeId: emp2.id, date: today, checkIn: "09:15", checkOut: "18:00", status: "present", location: "Mumbai Office", hoursWorked: "8.75" });
  await storage.createAttendance({ employeeId: emp3.id, date: today, checkIn: "10:00", checkOut: null, status: "present", location: "Remote - Hyderabad", hoursWorked: null });
  await storage.createAttendance({ employeeId: emp4.id, date: today, checkIn: "08:45", checkOut: "17:45", status: "present", location: "Delhi Office", hoursWorked: "9.00" });
  await storage.createAttendance({ employeeId: emp5.id, date: today, checkIn: null, checkOut: null, status: "absent", location: null, hoursWorked: null });

  await storage.createJobPosting({
    title: "Senior React Developer",
    department: "Engineering",
    location: "Bangalore",
    employmentType: "full-time",
    description: "Looking for an experienced React developer to join our frontend team.",
    requirements: "5+ years React experience, TypeScript, Node.js",
    salaryMin: "120000",
    salaryMax: "180000",
    status: "open",
    applicantCount: 24,
  });

  await storage.createJobPosting({
    title: "Product Designer",
    department: "Design",
    location: "Remote",
    employmentType: "full-time",
    description: "We need a creative product designer for our growing design team.",
    requirements: "3+ years product design, Figma, user research",
    salaryMin: "90000",
    salaryMax: "140000",
    status: "open",
    applicantCount: 18,
  });

  await storage.createJobPosting({
    title: "Data Analyst Intern",
    department: "Analytics",
    location: "Mumbai",
    employmentType: "internship",
    description: "Summer internship opportunity for data-driven individuals.",
    requirements: "Pursuing degree in CS/Statistics, Python, SQL",
    salaryMin: "25000",
    salaryMax: "35000",
    status: "open",
    applicantCount: 42,
  });

  await storage.createPayrollRecord({ employeeId: emp1.id, month: "February", year: 2026, basicSalary: "125000", deductions: "18750", bonus: "10000", netSalary: "116250", status: "paid" });
  await storage.createPayrollRecord({ employeeId: emp2.id, month: "February", year: 2026, basicSalary: "145000", deductions: "21750", bonus: "0", netSalary: "123250", status: "paid" });
  await storage.createPayrollRecord({ employeeId: emp3.id, month: "February", year: 2026, basicSalary: "95000", deductions: "14250", bonus: "5000", netSalary: "85750", status: "paid" });
  await storage.createPayrollRecord({ employeeId: emp4.id, month: "February", year: 2026, basicSalary: "110000", deductions: "16500", bonus: "0", netSalary: "93500", status: "pending" });
  await storage.createPayrollRecord({ employeeId: emp5.id, month: "February", year: 2026, basicSalary: "105000", deductions: "15750", bonus: "0", netSalary: "89250", status: "pending" });

  const { log } = await import("./index");
  log("Database seeded", "seed");
}
