# Onboarding handbook

How HRocket takes a selected candidate from offer to first day: the offer, the candidate's
acceptance, joining documents, the appointment letter, and confirming joining, which makes the
candidate an employee with an employee code and puts them in payroll.

Each step says **who** does it, **when** it can be done, **what to enter** and **what happens**,
with an example. The block under each step is the same step for Zyphos: when AI is switched off or
not working (handbook mode), Zyphos follows these blocks, from the **Handbook** button on any page.

```process
handbook: onboarding
title: Onboarding
summary: Offer → acceptance → documents verified → appointment letter → confirm joining (employee code, payroll) → first 100 days.
record: offers
state-field: status
states: [Draft, Released, Accepted, Joined, Declined]
roles: [hr, admin]
label: candidateName
```

## At a glance

| State | Means | Next |
|---|---|---|
| Draft | HR is preparing the offer | Release the offer |
| Released | The candidate has the offer | Record acceptance, or record decline |
| Accepted | The candidate said yes | Verify documents, appointment letter, confirm joining |
| Joined | The candidate is an employee | 100-day onboarding plan |
| Declined | The candidate said no | Nothing (the offer can be reopened on the Onboarding page) |

Example used below: **Asha Rao**, Operations Executive in Product Engineering at HfactoR, Chennai,
₹6,60,000 a year, expected to join on 18 January 2027.

## 1. Prepare the offer

HR (or an administrator) creates the offer as a **draft**. Enter the candidate's name and personal
email, the role, department, location, company, expected joining date and annual CTC. Nothing is
sent to the candidate yet.

On the Onboarding page (**New offer**) the salary breakup is worked out from the pay group as you
type, and the offer letter is previewed. From the handbook, the offer starts with the essentials;
open it on the Onboarding page to check the breakup before releasing it.

- Example: Asha Rao, asha.rao@example.com, Operations Executive, Product Engineering, Chennai, HF,
  joining 2027-01-18, CTC 660000 → offer **Draft**.

```process
step: draft-offer
name: Prepare the offer
who: [hr, admin]
page: onboarding
starts: true
ask:
  - { field: candidateName, label: Candidate's full name, required: true }
  - { field: candidateEmail, label: Personal email, type: email, required: true }
  - { field: designation, label: Designation, required: true }
  - { field: department, label: Department, required: true }
  - { field: location, label: Location }
  - { field: entityCode, label: Company code (e.g. HF), required: true }
  - { field: joinDate, label: Expected date of joining, type: date, required: true }
  - { field: ctcAnnual, label: Annual CTC, type: number, required: true }
  - { field: managerName, label: Reporting manager }
do:
  - create:
      collection: offers
      data:
        candidateName: "{{inputs.candidateName}}"
        candidateEmail: { lower: "{{inputs.candidateEmail}}" }
        designation: "{{inputs.designation}}"
        department: "{{inputs.department}}"
        location: "{{inputs.location}}"
        entityCode: { upper: "{{inputs.entityCode}}" }
        joinDate: "{{inputs.joinDate}}"
        expectedJoinDate: "{{inputs.joinDate}}"
        ctcAnnual: { number: "{{inputs.ctcAnnual}}" }
        managerName: "{{inputs.managerName}}"
        country: IN
        employmentType: Full-time
        status: Draft
        createdOn: "{{today}}"
to: Draft
next: [release-offer]
if-fails: "Check that the candidate's email is right and the CTC is a number. Only HR and administrators can create offers."
```

## 2. Release (send) the offer

When the offer is final, HR **releases** it: the candidate gets the offer by email, a
pre-onboarding plan starts (regular updates until the joining day), and, in the published app, an
invitation to the candidate portal with an access code, where they accept the offer, fill in the
joining form and upload documents.

Release from the Onboarding page whenever you can: it attaches the offer letter as a PDF and
checks the minimum wage. From the handbook the email gives the offer's details without the PDF;
you can send the letter later from the Onboarding page (**Resend letter**).

- Before: name, personal email, designation, joining date and CTC are filled in.
- Example: Asha's offer is released on 21 Dec 2026 → state **Released**, email to
  asha.rao@example.com, pre-onboarding plan **Active**.

```process
step: release-offer
name: Release the offer
who: [hr, admin]
page: onboarding
from: [Draft]
when:
  - "candidateEmail exists"
  - "designation exists"
  - "joinDate exists"
  - "ctcAnnual > 0"
do:
  - update: { releasedOn: "{{today}}", responseFrom: "{{now}}" }
  - create:
      collection: preboardingPlans
      data: { offerId: "{{record.id}}", candidateName: "{{record.candidateName}}", candidateEmail: "{{record.candidateEmail}}", designation: "{{record.designation}}", entityCode: "{{record.entityCode}}", joinDate: "{{record.joinDate}}", status: Active, startedOn: "{{today}}", items: [] }
  - update: { collection: candidates, id: "{{record.candidateId}}", data: { stage: Offer }, if: "candidateId exists" }
  - email:
      to: "{{record.candidateEmail}}"
      subject: "Your offer: {{record.designation}}"
      text: |
        Dear {{record.candidateName}},

        Congratulations! We're delighted to offer you the role of {{record.designation}} in {{record.department}}, joining on {{record.joinDate}}, at an annual CTC of {{record.ctcAnnual}}.

        Your offer letter follows separately. You'll also get an email with a link and access code to your candidate portal, where you can accept the offer, fill in your joining form and upload your documents.

        {{user.name}}
  - invite: { email: "{{record.candidateEmail}}", name: "{{record.candidateName}}", mobile: "{{record.mobile}}", roles: [candidate], days: 60 }
  - note: "Send the offer letter PDF from the Onboarding page (Resend letter) if the candidate needs it."
to: Released
next: [record-acceptance, record-decline]
if-fails: "If the email isn't delivered, check the address on the offer and resend it from the Onboarding page's Emails tab. If the portal invitation fails, use Invite to portal on the offer."
```

## 3. Record the candidate's acceptance

Most candidates accept in the candidate portal, and the offer moves to **Accepted** by itself the
next time the Onboarding page is opened. When a candidate accepts by email or phone, HR records it
here.

- Example: Asha replies "I accept" on 22 Dec 2026 → **Accepted**, accepted on 2026-12-22.

```process
step: record-acceptance
name: Record acceptance
who: [hr, admin]
page: onboarding
from: [Released]
ask:
  - { field: acceptedOn, label: Accepted on, type: date, default: "{{today}}", required: true }
do:
  - update: { acceptedOn: "{{inputs.acceptedOn}}", acceptedVia: HR }
to: Accepted
next: [verify-documents, send-appointment-letter, confirm-joining]
```

## 4. Record a decline

If the candidate turns the offer down (before or after accepting), HR records it with the reason.
The candidate moves to **Rejected** in Recruitment and the pre-onboarding updates stop. Revoke
their portal access on the Onboarding page.

- Example: a candidate takes another offer → **Declined**, category "Accepted another offer".

```process
step: record-decline
name: Record a decline
who: [hr, admin]
page: onboarding
from: [Released, Accepted]
ask:
  - { field: declineCategory, label: Reason, type: choice, options: [Accepted another offer, Compensation, Location, Role, Personal, No response, Other], required: true }
  - { field: declineReason, label: Details, type: textarea }
do:
  - update: { declinedOn: "{{today}}", declinedBy: "{{user.name}}", declinedVia: HR, declineCategory: "{{inputs.declineCategory}}", declineReason: "{{inputs.declineReason}}" }
  - update: { collection: candidates, id: "{{record.candidateId}}", data: { stage: Rejected, rejectReason: Declined the offer }, if: "candidateId exists" }
  - update: { collection: preboardingPlans, where: { offerId: "{{record.id}}" }, data: { status: Stopped } }
  - note: "Revoke the candidate's portal access on the Onboarding page."
to: Declined
```

## 5. Verify the joining documents

The candidate uploads their documents in the portal (ID, address proof, education, experience,
bank proof, photo). Users with the **verify joining documents** permission (HR, administrators)
open **Candidate documents**, preview each file and mark it **Verified** or **Rejected** with a
note; a rejected document goes back to the candidate to upload again. Joining can only be
confirmed when every document is verified.

This step is done on the Candidate documents page; the handbook shows how many are waiting.

- Example: Asha uploads 6 documents → HR verifies 5 and rejects the blurred PAN card with
  "Please upload a clearer scan" → Asha uploads it again → HR verifies it.

```process
step: verify-documents
name: Verify joining documents
who: [hr, admin]
page: candidate-documents
from: [Accepted]
when:
  - "count(onboardingDocs where offerId = {{record.id}} and status = Uploaded) > 0"
next: [confirm-joining]
if-fails: "If the Candidate documents page is missing from your menu, ask an administrator to add it to your role in Access Control."
```

## 6. Send the appointment letter

After acceptance, HR sends the appointment letter from **Joiners** on the Onboarding page (it is
generated from the letter template, as a PDF), and marks it accepted when the candidate signs it.
The letter can also be sent after joining is confirmed; it then carries the employee code.

- Example: HR emails Asha's appointment letter on 23 Dec 2026; she signs it on 26 Dec → mark
  accepted.

```process
step: send-appointment-letter
name: Send the appointment letter
who: [hr, admin]
page: onboarding
from: [Accepted, Joined]
when:
  - "appointmentReleasedOn missing"
next: [mark-appointment-accepted]
```

```process
step: mark-appointment-accepted
name: Mark the appointment letter accepted
who: [hr, admin]
page: onboarding
from: [Accepted, Joined]
when:
  - "appointmentReleasedOn exists"
  - "appointmentAcceptedOn missing"
ask:
  - { field: acceptedOn, label: Signed on, type: date, default: "{{today}}", required: true }
do:
  - update: { appointmentAcceptedOn: "{{inputs.acceptedOn}}" }
```

## 7. Confirm joining and give the employee code

On the day the candidate reports, HR **confirms joining**. This makes them an employee:

1. **Date of joining**: the expected date is filled in; change it if they reported on another day.
   The date entered is used everywhere: employee record, probation, offer and payroll.
2. **Pay group**: required, since payroll only includes employees with a pay group.
3. **Work email**: the address they will sign in with.
4. **Employee code**: the next code in the company's sequence, from Organisation → Employee codes
   (pattern and next number), never one already in use.

Joining can be confirmed only when all their documents are verified. Then Zyphos creates the
employee record (probation end = date of joining + probation months − 1 day), moves the
documents to the employee's file, marks the candidate **Hired**, completes the pre-onboarding
plan, records a **Joined** lifecycle event, starts the 100-day onboarding plan and, if asked,
emails a welcome with the code.

- Example: Asha reports on 18 Jan 2027. HfactoR's pattern is `{ENT}-{SEQ4}` with next number 2
  → employee **HF-0002**, pay group IN-STD, work email asha.rao@hfactor.app, probation 6 months
  → probation ends 2027-07-17. The offer becomes **Joined**.

On the Onboarding page the same step also files the offer and appointment letters, revokes the
candidate portal, changes the candidate's access to Employee and assigns mandatory courses. From
the handbook, do those from the Onboarding page afterwards (the notes at the end remind you).

```process
step: confirm-joining
name: Confirm joining
who: [hr, admin]
page: onboarding
from: [Accepted]
when:
  - "candidateName exists"
  - "count(onboardingDocs where offerId = {{record.id}}) > 0"
  - "count(onboardingDocs where offerId = {{record.id}} and status != Verified) = 0"
  - "count(employees where offerId = {{record.id}}) = 0"
ask:
  - { field: joinDate, label: Date of joining, type: date, default: "{{record.joinDate}}", required: true, help: "The day they reported. Expected date from the offer." }
  - { field: payGroupCode, label: Pay group, type: choice, options-from: { collection: payGroups, value: code, label: name, where: { status: Active } }, default: "{{record.payGroupCode}}", required: true }
  - { field: workEmail, label: Work email, type: email, default: "{{record.workEmail}}", required: true }
  - { field: notify, label: Email a welcome with the code, type: choice, options: [Yes, No], default: "Yes" }
do:
  - lookup: { collection: companySettings, where: { code: "{{record.entityCode}}" }, as: settings }
  - lookup: { collection: companySettings, where: { companyId: "{{company.id}}" }, as: settings, if: "settings.code missing" }
  - code: { collection: employees, field: empCode, pattern: "{{settings.codePattern|{ENT}-{SEQ4}}}", ent: "{{settings.code|record.entityCode}}", start: "{{settings.nextSeq|1}}", dept: "{{record.department}}", as: empCode }
  - set:
      firstName: { word: "{{record.candidateName}}", index: 0 }
      lastName: { rest: "{{record.candidateName}}" }
      probationMonths: { number: { first: ["{{record.probationMonths}}", "{{settings.probationMonths}}", 0] } }
  - set:
      probationEnd: { if: "probationMonths > 0", then: { date: "{{inputs.joinDate}}", addMonths: "{{probationMonths}}", addDays: -1 }, else: "" }
      empStatus: { if: "probationMonths > 0", then: Probation, else: Confirmed }
      confirmationDate: { if: "probationMonths > 0", then: "", else: "{{inputs.joinDate}}" }
  - create:
      collection: employees
      as: employee
      data:
        empCode: "{{empCode}}"
        firstName: "{{firstName}}"
        lastName: "{{lastName}}"
        email: { lower: "{{inputs.workEmail}}" }
        personalEmail: "{{record.candidateEmail}}"
        mobile: "{{record.mobile}}"
        gender: "{{record.gender}}"
        dob: "{{record.dob}}"
        nationality: "{{record.nationality}}"
        maritalStatus: "{{record.maritalStatus}}"
        entityCode: "{{settings.code|record.entityCode}}"
        payGroupCode: "{{inputs.payGroupCode}}"
        department: "{{record.department}}"
        businessVertical: "{{record.businessVertical}}"
        costCentre: "{{record.costCentre}}"
        designation: "{{record.designation}}"
        grade: "{{record.grade}}"
        level: "{{record.level}}"
        location: "{{record.location}}"
        state: "{{record.state}}"
        country: "{{record.country|IN}}"
        joinDate: "{{inputs.joinDate}}"
        employmentType: "{{record.employmentType|Full-time}}"
        noticeDays: { number: { first: ["{{record.noticeDays}}", "{{settings.noticeDays}}", 30] } }
        managerName: "{{record.managerName}}"
        status: "{{empStatus}}"
        probationMonths: "{{probationMonths}}"
        probationEndDate: "{{probationEnd}}"
        confirmationDate: "{{confirmationDate}}"
        coreConfirmed: false
        ctcAnnual: { number: "{{record.ctcAnnual}}" }
        monthlyGross: { number: "{{record.monthlyGross}}" }
        skillCategory: "{{record.skillCategory}}"
        taxRegime: "{{record.taxRegime|New}}"
        residency: "{{record.residency}}"
        pfApplicable: true
        source: Onboarded
        currentAddress: "{{record.currentAddress}}"
        permanentAddress: { if: "sameAddress = true", then: "{{record.currentAddress}}", else: "{{record.permanentAddress}}" }
        bankName: "{{record.joining.bank.bankName}}"
        bankAccountMasked: "{{record.joining.bank.accountMasked}}"
        bankRouting: "{{record.joining.bank.routing}}"
        bankAccountType: "{{record.joining.bank.accountType}}"
        panMasked: "{{record.joining.official.panMasked}}"
        uanMasked: "{{record.joining.official.uanMasked}}"
        family: "{{record.joining.family}}"
        education: "{{record.joining.education}}"
        experience: "{{record.joining.experience}}"
        fresher: "{{record.joining.fresher}}"
        offerId: "{{record.id}}"
        candidateId: "{{record.candidateId}}"
        convertedFrom: Candidate
        joinConfirmedOn: "{{today}}"
        joinConfirmedBy: "{{user.name}}"
  - upsert: { collection: companySettings, where: { companyId: "{{settings.companyId|company.id}}" }, data: { nextSeq: "{{empCode_next}}" } }
  - update:
      empCode: "{{empCode}}"
      joinedOn: "{{inputs.joinDate}}"
      joinDate: "{{inputs.joinDate}}"
      expectedJoinDate: { first: ["{{record.expectedJoinDate}}", "{{record.joinDate}}"] }
      entityCode: "{{settings.code|record.entityCode}}"
      payGroupCode: "{{inputs.payGroupCode}}"
      workEmail: { lower: "{{inputs.workEmail}}" }
      joinConfirmedOn: "{{today}}"
      joinConfirmedBy: "{{user.name}}"
  - update: { collection: candidates, id: "{{record.candidateId}}", data: { stage: Hired }, if: "candidateId exists" }
  - update: { collection: onboardingDocs, where: { offerId: "{{record.id}}" }, data: { employeeId: "{{empCode}}", employeeName: "{{record.candidateName}}" } }
  - update: { collection: preboardingPlans, where: { offerId: "{{record.id}}" }, data: { status: Completed } }
  - create:
      collection: lifecycleEvents
      data: { employeeId: "{{empCode}}", employeeName: "{{record.candidateName}}", type: Joined, date: "{{inputs.joinDate}}", effectiveDate: "{{inputs.joinDate}}", recordedOn: "{{today}}", details: "Joined as {{record.designation}}. Converted from candidate (offer {{record.offerRef}}).", by: "{{user.name}}" }
  - create:
      collection: onboardingPlans
      data:
        employeeId: "{{empCode}}"
        employeeName: "{{record.candidateName}}"
        designation: "{{record.designation}}"
        entityCode: "{{settings.code|record.entityCode}}"
        joinDate: "{{inputs.joinDate}}"
        managerName: "{{record.managerName}}"
        buddyName: ""
        status: In progress
        checklist:
          - { task: Email and tool access, owner: IT, done: false }
          - { task: Original documents verified, owner: HR, done: false }
          - { task: Collect the signed appointment letter, owner: HR, done: false }
          - { task: UAN linked and PF/ESI registration, owner: Payroll, done: false }
          - { task: Bank details verified for payroll, owner: Payroll, done: false }
          - { task: Team introduction and first 1:1, owner: Manager, done: false }
          - { task: Mandatory trainings, owner: Employee, done: false }
          - { task: 30-day check-in with HR, owner: HR, done: false }
          - { task: 60-day check-in with HR, owner: HR, done: false }
          - { task: 90-day review with manager, owner: Manager, done: false }
        plan:
          - { phase: Days 1–30, title: Complete orientation and meet key stakeholders, done: false }
          - { phase: Days 31–60, title: Deliver a first meaningful piece of work, done: false }
          - { phase: Days 61–100, title: Own a workstream end to end, done: false }
  - email:
      if: "inputs.notify = Yes"
      to: "{{record.candidateEmail}}"
      subject: "Welcome: your employee code is {{empCode}}"
      text: |
        Dear {{firstName}},

        Welcome! Your joining is confirmed from {{inputs.joinDate}}.

        Employee code: {{empCode}}
        Work email: {{inputs.workEmail}}
        Reporting to: {{record.managerName|your manager}}

        From now on, sign in with your work email.

        {{user.name}}
  - note: "Employee {{empCode}} created. On the Onboarding page: send or revise the appointment letter, revoke the candidate portal, and change the candidate's access to Employee (Users → Zyphos sync)."
to: Joined
next: [start-onboarding-plan]
if-fails: "If a document isn't verified, verify or reject it on Candidate documents first. If no pay group is offered, add one in Payroll Setup. If the code is taken, check Organisation → Employee codes (next number)."
```

## 8. The first 100 days

The onboarding plan (checklist and 100-day goals) is followed on the **Lifecycle** and **Onboarding**
pages: IT gives access, payroll registers PF/ESI and checks the bank details, the manager holds the
first 1:1, HR checks in at 30, 60 and 90 days.

```process
step: start-onboarding-plan
name: Follow the 100-day plan
who: [hr, admin, manager]
page: onboarding
from: [Joined]
when:
  - "count(onboardingPlans where employeeId = {{record.empCode}}) > 0"
```

## When something goes wrong

- **The candidate can't open the portal link**: check the email and the access code on the offer
  (Onboarding → the offer → Portal). Resend the invitation for a new code.
- **A document is wrong**: reject it with a note; the candidate sees the note and uploads again.
- **The joining date changed after the appointment letter was sent**: confirm joining with the
  real date, then revise the appointment letter under Joiners.
- **Two people confirm the same candidate**: Zyphos refuses the second (the employee record already
  exists).
