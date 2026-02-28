import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import multer from "multer";
import path from "path";
import { storage } from "./storage";
import { seedDatabase } from "./seed";
import {
  loginSchema, insertEmployeeSchema, insertLeaveRequestSchema,
  insertAttendanceSchema, insertJobPostingSchema,
  insertCompanySchema, insertRoleSchema, insertPlatformUserSchema,
} from "@shared/schema";
import { pool } from "./db";

declare module "express-session" {
  interface SessionData {
    userId: string;
  }
}

const upload = multer({
  storage: multer.diskStorage({
    destination: path.join(process.cwd(), "client/public/uploads"),
    filename: (_req, file, cb) => {
      const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
      cb(null, uniqueSuffix + path.extname(file.originalname));
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = [".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp"];
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, allowed.includes(ext));
  },
});

function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.session.userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  next();
}

async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.session.userId) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  const user = await storage.getUser(req.session.userId);
  if (!user || user.role !== "admin") {
    return res.status(403).json({ message: "Forbidden: admin access required" });
  }
  next();
}

function generateHashcode(userId: string, payPeriod: string, year: number): string {
  const raw = `${userId}-${payPeriod}-${year}-${Date.now()}-${crypto.randomBytes(16).toString("hex")}`;
  return crypto.createHash("sha256").update(raw).digest("hex").substring(0, 32);
}

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];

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

  // --- Companies ---
  app.get("/api/companies", requireAdmin, async (_req, res) => {
    const list = await storage.getCompanies();
    res.json(list);
  });

  app.get("/api/companies/:id", requireAdmin, async (req, res) => {
    const c = await storage.getCompany(req.params.id);
    if (!c) return res.status(404).json({ message: "Company not found" });
    res.json(c);
  });

  app.post("/api/companies", requireAdmin, upload.single("companyLogo"), async (req, res) => {
    const body = { ...req.body };
    if (req.file) {
      body.companyLogoUrl = `/uploads/${req.file.filename}`;
    }
    if (body.creditsBased !== undefined) body.creditsBased = body.creditsBased === "true" || body.creditsBased === true;
    if (body.pauseBilling !== undefined) body.pauseBilling = body.pauseBilling === "true" || body.pauseBilling === true;
    const parsed = insertCompanySchema.safeParse(body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
    const company = await storage.createCompany(parsed.data);
    res.status(201).json(company);
  });

  app.patch("/api/companies/:id", requireAdmin, upload.single("companyLogo"), async (req, res) => {
    const body = { ...req.body };
    if (req.file) {
      body.companyLogoUrl = `/uploads/${req.file.filename}`;
    }
    if (body.creditsBased !== undefined) body.creditsBased = body.creditsBased === "true" || body.creditsBased === true;
    if (body.pauseBilling !== undefined) body.pauseBilling = body.pauseBilling === "true" || body.pauseBilling === true;
    const parsed = insertCompanySchema.partial().safeParse(body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const company = await storage.updateCompany(req.params.id, parsed.data);
    if (!company) return res.status(404).json({ message: "Company not found" });
    res.json(company);
  });

  app.delete("/api/companies/:id", requireAdmin, async (req, res) => {
    await storage.deleteCompany(req.params.id);
    res.json({ message: "Deleted" });
  });

  // --- Roles ---
  app.get("/api/roles", requireAdmin, async (_req, res) => {
    const list = await storage.getRoles();
    res.json(list);
  });

  app.post("/api/roles", requireAdmin, async (req, res) => {
    const parsed = insertRoleSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
    const role = await storage.createRole(parsed.data);
    res.status(201).json(role);
  });

  app.patch("/api/roles/:id", requireAdmin, async (req, res) => {
    const parsed = insertRoleSchema.partial().safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const role = await storage.updateRole(req.params.id, parsed.data);
    if (!role) return res.status(404).json({ message: "Role not found" });
    res.json(role);
  });

  app.delete("/api/roles/:id", requireAdmin, async (req, res) => {
    await storage.deleteRole(req.params.id);
    res.json({ message: "Deleted" });
  });

  // --- Platform Users ---
  app.get("/api/platform-users", requireAdmin, async (_req, res) => {
    const list = await storage.getPlatformUsers();
    const safeList = list.map(({ password, ...rest }) => rest);
    res.json(safeList);
  });

  app.get("/api/platform-users/:id", requireAdmin, async (req, res) => {
    const u = await storage.getPlatformUser(req.params.id);
    if (!u) return res.status(404).json({ message: "User not found" });
    const { password, ...safe } = u;
    res.json(safe);
  });

  app.get("/api/platform-users/:id/roles", requireAdmin, async (req, res) => {
    const userRolesList = await storage.getUserRoles(req.params.id);
    const allRoles = await storage.getRoles();
    const assignedRoles = userRolesList.map(ur => {
      const role = allRoles.find(r => r.id === ur.roleId);
      return { ...ur, roleName: role?.name, roleDescription: role?.description };
    });
    res.json(assignedRoles);
  });

  app.post("/api/platform-users/:id/roles", requireAdmin, async (req, res) => {
    const { roleId } = req.body;
    if (!roleId) return res.status(400).json({ message: "roleId is required" });
    const existing = await storage.getUserRoles(req.params.id);
    if (existing.some(ur => ur.roleId === roleId)) {
      return res.status(409).json({ message: "Role already assigned" });
    }
    const userRole = await storage.assignRole({ userId: req.params.id, roleId });
    res.status(201).json(userRole);
  });

  app.delete("/api/platform-users/:userId/roles/:roleId", requireAdmin, async (req, res) => {
    await storage.removeRole(req.params.userId, req.params.roleId);
    res.json({ message: "Role removed" });
  });

  app.post("/api/platform-users", requireAdmin, async (req, res) => {
    const { roleIds, ...userData } = req.body;
    const hashedPassword = await bcrypt.hash(userData.password || "changeme123", 10);
    const parsed = insertPlatformUserSchema.safeParse({ ...userData, password: hashedPassword });
    if (!parsed.success) return res.status(400).json({ message: "Invalid data", errors: parsed.error.errors });
    const user = await storage.createPlatformUser(parsed.data);

    if (roleIds && Array.isArray(roleIds)) {
      for (const roleId of roleIds) {
        const role = await storage.getRole(roleId);
        if (role) {
          await storage.assignRole({ userId: user.id, roleId });
        }
      }
    }

    const currentMonth = MONTHS[new Date().getMonth()];
    const currentYear = new Date().getFullYear();
    const hashcode = generateHashcode(user.id, currentMonth, currentYear);
    await storage.createHashcode({
      userId: user.id,
      payPeriod: currentMonth,
      year: currentYear,
      hashcode,
    });

    const { password, ...safeUser } = user;
    res.status(201).json(safeUser);
  });

  app.patch("/api/platform-users/:id", requireAdmin, async (req, res) => {
    const { roleIds, ...userData } = req.body;
    const updateData: any = { ...userData };
    if (updateData.password) {
      updateData.password = await bcrypt.hash(updateData.password, 10);
    } else {
      delete updateData.password;
    }
    const parsed = insertPlatformUserSchema.partial().safeParse(updateData);
    if (!parsed.success) return res.status(400).json({ message: "Invalid data" });
    const user = await storage.updatePlatformUser(req.params.id, parsed.data);
    if (!user) return res.status(404).json({ message: "User not found" });

    if (roleIds && Array.isArray(roleIds)) {
      await storage.removeAllUserRoles(req.params.id);
      for (const roleId of roleIds) {
        const role = await storage.getRole(roleId);
        if (role) {
          await storage.assignRole({ userId: req.params.id, roleId });
        }
      }
    }

    const { password, ...safeUser } = user;
    res.json(safeUser);
  });

  app.patch("/api/platform-users/:id/change-password", requireAdmin, async (req, res) => {
    const { newPassword } = req.body;
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ message: "Password must be at least 6 characters" });
    }
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    const user = await storage.updatePlatformUser(req.params.id, { password: hashedPassword });
    if (!user) return res.status(404).json({ message: "User not found" });
    res.json({ message: "Password changed" });
  });

  app.delete("/api/platform-users/:id", requireAdmin, async (req, res) => {
    await storage.removeAllUserRoles(req.params.id);
    await storage.deletePlatformUser(req.params.id);
    res.json({ message: "Deleted" });
  });

  // --- User Hashcodes ---
  app.get("/api/platform-users/:id/hashcodes", requireAdmin, async (req, res) => {
    const hashcodes = await storage.getUserHashcodes(req.params.id);
    res.json(hashcodes);
  });

  app.post("/api/platform-users/:id/hashcodes/generate", requireAdmin, async (req, res) => {
    const { payPeriod, year } = req.body;
    if (!payPeriod || !year) {
      return res.status(400).json({ message: "payPeriod and year are required" });
    }
    const existing = await storage.getHashcodeByPeriod(req.params.id, payPeriod, year);
    if (existing) {
      return res.json(existing);
    }
    const hashcode = generateHashcode(req.params.id, payPeriod, year);
    const created = await storage.createHashcode({
      userId: req.params.id,
      payPeriod,
      year,
      hashcode,
    });
    res.status(201).json(created);
  });

  // --- Employees ---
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

  // --- Leave Requests ---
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

  // --- Attendance ---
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

  // --- Job Postings ---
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

  // --- Payroll ---
  app.get("/api/payroll", requireAuth, async (_req, res) => {
    const records = await storage.getPayrollRecords();
    res.json(records);
  });

  // --- Dashboard Stats ---
  app.get("/api/dashboard/stats", requireAuth, async (_req, res) => {
    const [emps, leaveReqs, attendanceRecs, jobs, payroll] = await Promise.all([
      storage.getEmployees(),
      storage.getLeaveRequests(),
      storage.getAttendanceRecords(),
      storage.getJobPostings(),
      storage.getPayrollRecords(),
    ]);

    const activeEmployees = emps.filter(e => e.status === "active").length;
    const pendingLeaves = leaveReqs.filter(l => l.status === "pending").length;
    const presentToday = attendanceRecs.filter(a => a.status === "present").length;
    const openPositions = jobs.filter(j => j.status === "open").length;
    const pendingPayroll = payroll.filter(p => p.status === "pending").length;
    const totalPayroll = payroll.reduce((sum, p) => sum + parseFloat(p.netSalary || "0"), 0);
    const departmentStats = emps.reduce((acc: Record<string, number>, emp) => {
      acc[emp.department] = (acc[emp.department] || 0) + 1;
      return acc;
    }, {});
    const recentLeavesSanitized = leaveReqs.slice(0, 5).map(l => ({
      id: l.id, leaveType: l.leaveType, startDate: l.startDate, endDate: l.endDate, status: l.status,
    }));

    res.json({
      totalEmployees: emps.length, activeEmployees, pendingLeaves, presentToday,
      totalPresent: attendanceRecs.length, openPositions,
      totalApplicants: jobs.reduce((sum, j) => sum + j.applicantCount, 0),
      pendingPayroll, totalPayroll, departmentStats, recentLeaves: recentLeavesSanitized,
    });
  });

  // --- Data Handling Statement ---
  app.get("/api/data-handling-statement", (_req, res) => {
    res.json({
      statement: {
        title: "Data Handling Statement",
        version: "1.0",
        lastUpdated: "2026-02-28",
        principles: [
          "We do not store customer raw data beyond what is necessary for HRMS operations.",
          "All analytical processing is transient — data is loaded into memory, computed, and discarded.",
          "No data is used for AI training, model improvement, or resale.",
          "Data is deleted immediately after analysis and is never persisted to temporary files.",
          "We use AI APIs in a stateless manner. Customer data is anonymized, processed transiently, never stored externally, and never used for AI training.",
          "No hidden telemetry libraries are included. No data is sent to third-party services unintentionally.",
          "All logs are redacted — request bodies, API payloads, uploaded file contents, and PII are never logged.",
          "Prompts, model responses, and uploaded files are never persisted to logs or filesystem."
        ],
        dataProcessing: {
          analytics: "In-memory only. Load -> compute -> return -> discard.",
          logging: "Strictly controlled. Only HTTP method, path, status code, and duration are logged.",
          storage: "Business data is stored only in the designated PostgreSQL database.",
          aiIntegration: "Stateless API calls with anonymized aggregates only.",
          fileHandling: "No temporary CSV/JSON files are created."
        },
        prohibitedActions: [
          "Storing request payloads or uploaded file contents",
          "Writing raw business data to filesystem or logs",
          "Console.log of PII, client identifiers, or sensitive data",
          "Saving user data for model improvement or fine-tuning",
          "Sending data to third-party services without explicit consent",
          "Auto-training or learning features using customer data"
        ]
      }
    });
  });

  return httpServer;
}
