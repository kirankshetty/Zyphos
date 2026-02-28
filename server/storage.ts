import { eq } from "drizzle-orm";
import { db } from "./db";
import {
  users, employees, leaveRequests, attendance, jobPostings, payrollRecords,
  type User, type InsertUser,
  type Employee, type InsertEmployee,
  type LeaveRequest, type InsertLeaveRequest,
  type Attendance, type InsertAttendance,
  type JobPosting, type InsertJobPosting,
  type PayrollRecord, type InsertPayrollRecord,
} from "@shared/schema";

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;

  getEmployees(): Promise<Employee[]>;
  getEmployee(id: string): Promise<Employee | undefined>;
  createEmployee(emp: InsertEmployee): Promise<Employee>;
  updateEmployee(id: string, emp: Partial<InsertEmployee>): Promise<Employee | undefined>;
  deleteEmployee(id: string): Promise<void>;
  getEmployeeCount(): Promise<number>;

  getLeaveRequests(): Promise<LeaveRequest[]>;
  getLeaveRequestsByEmployee(employeeId: string): Promise<LeaveRequest[]>;
  createLeaveRequest(req: InsertLeaveRequest): Promise<LeaveRequest>;
  updateLeaveRequestStatus(id: string, status: string): Promise<LeaveRequest | undefined>;

  getAttendanceRecords(): Promise<Attendance[]>;
  getAttendanceByEmployee(employeeId: string): Promise<Attendance[]>;
  createAttendance(att: InsertAttendance): Promise<Attendance>;

  getJobPostings(): Promise<JobPosting[]>;
  getJobPosting(id: string): Promise<JobPosting | undefined>;
  createJobPosting(job: InsertJobPosting): Promise<JobPosting>;
  updateJobPosting(id: string, job: Partial<InsertJobPosting>): Promise<JobPosting | undefined>;

  getPayrollRecords(): Promise<PayrollRecord[]>;
  getPayrollByEmployee(employeeId: string): Promise<PayrollRecord[]>;
  createPayrollRecord(rec: InsertPayrollRecord): Promise<PayrollRecord>;
}

export class DatabaseStorage implements IStorage {
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user;
  }

  async createUser(user: InsertUser): Promise<User> {
    const [created] = await db.insert(users).values(user).returning();
    return created;
  }

  async getEmployees(): Promise<Employee[]> {
    return db.select().from(employees);
  }

  async getEmployee(id: string): Promise<Employee | undefined> {
    const [emp] = await db.select().from(employees).where(eq(employees.id, id));
    return emp;
  }

  async createEmployee(emp: InsertEmployee): Promise<Employee> {
    const [created] = await db.insert(employees).values(emp).returning();
    return created;
  }

  async updateEmployee(id: string, emp: Partial<InsertEmployee>): Promise<Employee | undefined> {
    const [updated] = await db.update(employees).set(emp).where(eq(employees.id, id)).returning();
    return updated;
  }

  async deleteEmployee(id: string): Promise<void> {
    await db.delete(employees).where(eq(employees.id, id));
  }

  async getEmployeeCount(): Promise<number> {
    const result = await db.select().from(employees);
    return result.length;
  }

  async getLeaveRequests(): Promise<LeaveRequest[]> {
    return db.select().from(leaveRequests);
  }

  async getLeaveRequestsByEmployee(employeeId: string): Promise<LeaveRequest[]> {
    return db.select().from(leaveRequests).where(eq(leaveRequests.employeeId, employeeId));
  }

  async createLeaveRequest(req: InsertLeaveRequest): Promise<LeaveRequest> {
    const [created] = await db.insert(leaveRequests).values(req).returning();
    return created;
  }

  async updateLeaveRequestStatus(id: string, status: string): Promise<LeaveRequest | undefined> {
    const [updated] = await db.update(leaveRequests).set({ status }).where(eq(leaveRequests.id, id)).returning();
    return updated;
  }

  async getAttendanceRecords(): Promise<Attendance[]> {
    return db.select().from(attendance);
  }

  async getAttendanceByEmployee(employeeId: string): Promise<Attendance[]> {
    return db.select().from(attendance).where(eq(attendance.employeeId, employeeId));
  }

  async createAttendance(att: InsertAttendance): Promise<Attendance> {
    const [created] = await db.insert(attendance).values(att).returning();
    return created;
  }

  async getJobPostings(): Promise<JobPosting[]> {
    return db.select().from(jobPostings);
  }

  async getJobPosting(id: string): Promise<JobPosting | undefined> {
    const [job] = await db.select().from(jobPostings).where(eq(jobPostings.id, id));
    return job;
  }

  async createJobPosting(job: InsertJobPosting): Promise<JobPosting> {
    const [created] = await db.insert(jobPostings).values(job).returning();
    return created;
  }

  async updateJobPosting(id: string, job: Partial<InsertJobPosting>): Promise<JobPosting | undefined> {
    const [updated] = await db.update(jobPostings).set(job).where(eq(jobPostings.id, id)).returning();
    return updated;
  }

  async getPayrollRecords(): Promise<PayrollRecord[]> {
    return db.select().from(payrollRecords);
  }

  async getPayrollByEmployee(employeeId: string): Promise<PayrollRecord[]> {
    return db.select().from(payrollRecords).where(eq(payrollRecords.employeeId, employeeId));
  }

  async createPayrollRecord(rec: InsertPayrollRecord): Promise<PayrollRecord> {
    const [created] = await db.insert(payrollRecords).values(rec).returning();
    return created;
  }
}

export const storage = new DatabaseStorage();
