# AgentHR - AI-Powered HRMS Platform

## Overview
An agentic HRMS platform covering hire-to-retire functions with AI-driven orchestration capabilities. Built with React, Node.js/Express, and PostgreSQL.

## Architecture
- **Frontend**: React + TypeScript + Tailwind CSS + Shadcn UI
- **Backend**: Express.js with session-based authentication
- **Database**: PostgreSQL with Drizzle ORM
- **Auth**: Session-based with bcryptjs password hashing

## Key Features
- Super-admin login (/super-admin) with email/password auth
- Dashboard with organizational overview
- Employee management (CRUD)
- Recruitment module (job postings)
- Leave management (request/approve/reject)
- Attendance tracking with location
- Payroll management

## Data Security Guardrails
- Process sensitive data in-memory only
- No raw business data written to filesystem or logs
- Session-based auth with PostgreSQL session store

## Login Credentials
- URL: /super-admin
- Email: superadmin@example.com
- Password: password123

## File Structure
- `shared/schema.ts` - All database schemas and types
- `server/routes.ts` - API endpoints with session auth
- `server/storage.ts` - Database storage layer (DatabaseStorage)
- `server/db.ts` - PostgreSQL connection
- `server/seed.ts` - Seed data for demo
- `client/src/App.tsx` - Main app with routing and auth
- `client/src/lib/auth.tsx` - Auth context provider
- `client/src/components/app-sidebar.tsx` - Navigation sidebar
- `client/src/pages/` - All page components (dashboard, employees, leave, attendance, recruitment, payroll, login)

## Database Tables
- users, employees, leave_requests, attendance, job_postings, payroll_records
