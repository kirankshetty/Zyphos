import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import bcrypt from "bcryptjs";
import { storage } from "./storage";
import { seedDatabase } from "./seed";
import { loginSchema, insertEmployeeSchema, insertLeaveRequestSchema, insertAttendanceSchema, insertJobPostingSchema } from "@shared/schema";
import { pool } from "./db";

declare module "express-session" {
  interface SessionData {
    userId: string;
  }
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.session.userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  next();
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  const PgSession = connectPgSimple(session);

  app.use(
    session({
      store: new PgSession({
        pool: pool,
        createTableIfMissing: true,
      }),
      secret: process.env.SESSION_SECRET!,
      resave: false,
      saveUninitialized: false,
      cookie: {
        maxAge: 24 * 60 * 60 * 1000,
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
      },
    })
  );

  await seedDatabase();

  app.post("/api/auth/login", async (req, res) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ message: "Invalid credentials format" });
      }

      const user = await storage.getUserByEmail(parsed.data.email);
      if (!user) {
        return res.status(401).json({ message: "Invalid email or password" });
      }

      const valid = await bcrypt.compare(parsed.data.password, user.password);
      if (!valid) {
        return res.status(401).json({ message: "Invalid email or password" });
      }

      req.session.userId = user.id;
      const { password, ...safeUser } = user;
      return res.json(safeUser);
    } catch (error) {
      return res.status(500).json({ message: "Login failed" });
    }
  });

  app.post("/api/auth/logout", (req, res) => {
    req.session.destroy(() => {
      res.json({ message: "Logged out" });
    });
  });

  app.get("/api/auth/me", async (req, res) => {
    if (!req.session.userId) {
      return res.status(401).json({ message: "Not authenticated" });
    }
    const user = await storage.getUser(req.session.userId);
    if (!user) {
      return res.status(401).json({ message: "User not found" });
    }
    const { password, ...safeUser } = user;
    return res.json(safeUser);
  });

  app.get("/api/employees", requireAuth, async (_req, res) => {
    const emps = await storage.getEmployees();
    res.json(emps);
  });

  app.get("/api/employees/:id", requireAuth, async (req, res) => {
    const emp = await storage.getEmployee(req.params.id);
    if (!emp) return res.status(404).json({ message: "Employee not found" });
    res.json(emp);
  });

  app.post("/api/employees", requireAuth, async (req, res) => {
    const parsed = insertEmployeeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
    const emp = await storage.createEmployee(parsed.data);
    res.status(201).json(emp);
  });

  app.patch("/api/employees/:id", requireAuth, async (req, res) => {
    const parsed = insertEmployeeSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const emp = await storage.updateEmployee(req.params.id, parsed.data);
    if (!emp) return res.status(404).json({ message: "Employee not found" });
    res.json(emp);
  });

  app.delete("/api/employees/:id", requireAuth, async (req, res) => {
    await storage.deleteEmployee(req.params.id);
    res.json({ message: "Deleted" });
  });

  app.get("/api/leave-requests", requireAuth, async (_req, res) => {
    const requests = await storage.getLeaveRequests();
    res.json(requests);
  });

  app.post("/api/leave-requests", requireAuth, async (req, res) => {
    const parsed = insertLeaveRequestSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const request = await storage.createLeaveRequest(parsed.data);
    res.status(201).json(request);
  });

  app.patch("/api/leave-requests/:id/status", requireAuth, async (req, res) => {
    const { status } = req.body;
    if (!["approved", "rejected", "pending"].includes(status)) {
      return res.status(400).json({ message: "Invalid status" });
    }
    const request = await storage.updateLeaveRequestStatus(req.params.id, status);
    if (!request) return res.status(404).json({ message: "Request not found" });
    res.json(request);
  });

  app.get("/api/attendance", requireAuth, async (_req, res) => {
    const records = await storage.getAttendanceRecords();
    res.json(records);
  });

  app.post("/api/attendance", requireAuth, async (req, res) => {
    const parsed = insertAttendanceSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const record = await storage.createAttendance(parsed.data);
    res.status(201).json(record);
  });

  app.get("/api/job-postings", requireAuth, async (_req, res) => {
    const jobs = await storage.getJobPostings();
    res.json(jobs);
  });

  app.post("/api/job-postings", requireAuth, async (req, res) => {
    const parsed = insertJobPostingSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const job = await storage.createJobPosting(parsed.data);
    res.status(201).json(job);
  });

  app.patch("/api/job-postings/:id", requireAuth, async (req, res) => {
    const parsed = insertJobPostingSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const job = await storage.updateJobPosting(req.params.id, parsed.data);
    if (!job) return res.status(404).json({ message: "Job not found" });
    res.json(job);
  });

  app.get("/api/payroll", requireAuth, async (_req, res) => {
    const records = await storage.getPayrollRecords();
    res.json(records);
  });

  app.get("/api/dashboard/stats", requireAuth, async (_req, res) => {
    const [employees, leaveReqs, attendanceRecs, jobs, payroll] = await Promise.all([
      storage.getEmployees(),
      storage.getLeaveRequests(),
      storage.getAttendanceRecords(),
      storage.getJobPostings(),
      storage.getPayrollRecords(),
    ]);

    const activeEmployees = employees.filter(e => e.status === "active").length;
    const pendingLeaves = leaveReqs.filter(l => l.status === "pending").length;
    const presentToday = attendanceRecs.filter(a => a.status === "present").length;
    const openPositions = jobs.filter(j => j.status === "open").length;
    const pendingPayroll = payroll.filter(p => p.status === "pending").length;
    const totalPayroll = payroll.reduce((sum, p) => sum + parseFloat(p.netSalary || "0"), 0);

    const departmentStats = employees.reduce((acc: Record<string, number>, emp) => {
      acc[emp.department] = (acc[emp.department] || 0) + 1;
      return acc;
    }, {});

    res.json({
      totalEmployees: employees.length,
      activeEmployees,
      pendingLeaves,
      presentToday,
      totalPresent: attendanceRecs.length,
      openPositions,
      totalApplicants: jobs.reduce((sum, j) => sum + j.applicantCount, 0),
      pendingPayroll,
      totalPayroll,
      departmentStats,
      recentLeaves: leaveReqs.slice(0, 5),
    });
  });

  return httpServer;
}
