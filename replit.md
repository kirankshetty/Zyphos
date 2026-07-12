# Zyphos - AI-Powered Business Apps Platform

## Overview
Zyphos is an agentic Operating System for businesses, powered by AI-driven orchestration. It aims to streamline business operations across any function, enhance decision-making with AI, and provide a comprehensive suite of tools for any organization. The platform offers a highly configurable and scalable solution for managing people, operations, finances, and other critical business functions — covering the end-to-end business lifecycle across any domain — while also empowering users to create custom applications and workflows using AI.

## User Preferences
No explicit user preferences were provided in the original document.

## System Architecture
Zyphos is built using a modern web stack. The **frontend** is developed with React, TypeScript, Tailwind CSS, and Shadcn UI for a responsive and intuitive user experience. The **backend** utilizes Express.js for robust API services, featuring session-based authentication for secure access. **PostgreSQL** serves as the primary database, managed with Drizzle ORM for efficient data interaction.

Key architectural patterns and features include:
- **Modular Design:** The platform is organized into domain modules deployable across HR, Finance, Supply Chain, Sales, Operations, and Compliance (e.g., Employee Management, Recruitment, Payroll, Leave Management), AI Agents, and Orchestrator workflows, ensuring maintainability and scalability.
- **Role-Based Access Control (RBAC):** Granular permissions are managed through roles, with access mappings defining what Orchestrators, AI Agents, Pages, and Sections a user or role can access. This is strictly enforced via API endpoints that filter navigation and content.
- **AI-Powered Core:**
    - **AI Agents System:** Configurable AI agents deployable across any business domain.
    - **AI Agent Orchestrator:** A sophisticated workflow engine employing Sequential, Supervisor, and Parallel orchestration patterns. It supports AI-powered workflow generation from natural language prompts, task decomposition (Supervisor mode), error handling with retry policies, and Human-in-the-Loop (HITL) review for critical decisions.
    - **Custom Page Builder:** Allows users to generate custom interface and report pages from natural language prompts, screenshots, or Figma descriptions. Pages can include forms, tables, stat cards, and action buttons, with event bindings to AI Agents or Orchestrator workflows.
    - **Domain Engine Generator:** AI-generates business rules, calculation engines, and regulatory structures for any domain using natural language prompts.
- **Multi-Tenancy and Company Management:** Supports the creation and management of multiple companies and sub-companies, each with unique login URLs (short codes), access controls, and billing configurations.
- **Billing and Credit Management:**
    - Usage-based credit deduction system for platform fees, active users, employees, workflows, and AI agents.
    - Credit limits per company, enforced through API responses.
    - Auto-Pay functionality with SmartTopup and configurable thresholds.
    - Detailed usage and billing history accessible via dedicated pages.
- **Security and Data Handling:** Emphasizes data security with stringent logging policies (redacting sensitive data), PII protection, and secure session-based authentication. A public Data Handling Statement is provided.
- **UI/UX:** A minimalistic dark-themed public landing page. User interfaces for platform users are dynamically generated based on assigned roles and permissions, with a clear sidebar navigation structure.
- **Email Service Configuration:** Allows flexible setup for various email providers (SMTP, Gmail, Outlook, SES, SendGrid, Mailgun).

## External Dependencies
- **Stripe:** Used for payment processing, subscription management, product/price management, and managing customer financial data.
- **Multer:** Utilized for handling file uploads, specifically for company logos.
- **bcryptjs:** Employed for secure password hashing.
- **PostgreSQL Session Store:** Used for persistent session management.
- **Email Service Providers:** Integration capabilities with SMTP, Gmail, Outlook, AWS SES, SendGrid, and Mailgun for sending emails.