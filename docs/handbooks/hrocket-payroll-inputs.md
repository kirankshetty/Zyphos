# Payroll inputs

This handbook explains how HR and Payroll add the month's one-off payroll inputs in HRocket: bonuses, incentives, overtime, arrears, reimbursements, recoveries and loss-of-pay days. Payroll reads these inputs when it processes the month for each pay group.

It is written for people and for Zyphos. The blocks marked `process` are what Zyphos follows. It uses them on the Payroll page, in the Handbook panel and in the Command Centre, even when AI is not available.

```process
handbook: payroll-inputs
title: Payroll inputs
summary: Add the month's one-off earnings, deductions and loss-of-pay days for an employee or for everyone.
record: payrollInputs
state-field: status
states: []
roles: [hr, admin]
label: employeeName
```

## Before you start

- Every input belongs to a **payroll month** (YYYY-MM) and to the employee's **pay group** (IN-STD, SG-STD …). Zyphos takes the pay group from the employee record.
- You can add inputs while the month is **Open** or **Processed**. When you add an input to a Processed month, the month goes back to **Open**, so remember to process it again.
- Once a month is **Locked** or **Paid** it can't change. Add the input to the next month instead, for example as arrears.
- Components come from **Payroll setup → Pay components**. Use the component's code (BONUS, INCENTIVE, OT, ARREAR, REIMB, LOAN …). Deduction components, such as LOAN recovery, are recorded as deductions. Everything else is recorded as an earning.

## 1. Add an earning or a deduction

Use this step for a one-off amount in one month: a bonus, an incentive, overtime, arrears, a reimbursement or a loan recovery. To give the same amount to everyone, choose **all** for the employee. Zyphos then adds one input per employee, and you see the full list before anything is saved.

Example: *Add BONUS of 2000 for Rahul Kumar for December 2026.* This adds an earning of 2,000 (Bonus) to Rahul's December payroll in his pay group. In the Command Centre you can type:

- `add bonus of 2000 for Rahul for December`
- `add incentive 1500 for all employees`
- `add 3000 loan for Amol Jadhav for 2026-12`

```process
step: add-input
name: Add an earning or a deduction
who: [hr, admin]
starts: true
page: payroll
ask:
  - { field: employee, label: Employee, type: choice, required: true, options-from: { collection: employees, value: empCode, label: "{{firstName}} {{lastName}}" } }
  - { field: code, label: Component, type: choice, required: true, options-from: { collection: payComponents, value: code, label: name } }
  - { field: amount, label: Amount, type: number, required: true }
  - { field: month, label: Payroll month, type: month, default: "{{month}}", required: true }
  - { field: note, label: Note, type: text }
when:
  - "inputs.amount > 0"
do:
  - lookup: { collection: employees, where: { empCode: "{{inputs.employee}}" }, as: emp }
  - lookup: { collection: payComponents, where: { code: "{{inputs.code}}" }, as: comp }
  - stop: { text: "{{emp.firstName}} {{emp.lastName}} has no pay group: set it on the Employees page first", if: "emp.payGroupCode missing" }
  - lookup: { collection: payrollPeriods, where: { month: "{{inputs.month}}", payGroupCode: "{{emp.payGroupCode}}" }, as: period }
  - stop: { text: "Payroll for {{inputs.month}} ({{emp.payGroupCode}}) is {{period.status}}: add it to the next month instead", if: "period.status in [Locked, Paid]" }
  - update: { collection: payrollPeriods, where: { month: "{{inputs.month}}", payGroupCode: "{{emp.payGroupCode}}", status: Processed }, data: { status: Open } }
  - create:
      collection: payrollInputs
      data:
        month: "{{inputs.month}}"
        payGroupCode: "{{emp.payGroupCode}}"
        employeeId: "{{emp.empCode}}"
        employeeName: { join: ["{{emp.firstName}}", "{{emp.lastName}}"] }
        type: { if: "comp.type in [Deduction, Statutory deduction]", then: Deduction, else: Earning }
        code: "{{inputs.code}}"
        label: "{{comp.name|inputs.code}}"
        amount: { number: "{{inputs.amount}}" }
        note: "{{inputs.note}}"
        source: Command Centre
        enteredBy: "{{user.name}}"
        enteredOn: "{{today}}"
if-fails: "Check that the employee has a pay group and that the month isn't locked. For a locked month, add the amount to the next month as ARREAR."
say:
  - "add {code} of {amount} for {employee} [for {month}]"
  - "add {code} {amount} for {employee} [for {month}]"
  - "add {amount} {code} for {employee} [for {month}]"
  - "add {amount} as {code} for {employee} [for {month}]"
  - "give {employee} {code} of {amount} [for {month}]"
```

## 2. Set loss-of-pay days

Use this step for unpaid absence that didn't come from an approved leave request. Approved leave without pay reaches payroll by itself. Setting the days again for the same month **replaces** the earlier figure; it doesn't add to it.

Example: *2 days loss of pay for Satish Kumar in December.* Satish's December pay is then for the month's days less 2. In the Command Centre:

- `add 2 lop days for Satish for December`
- `set 1.5 days lop for Satish Kumar`

```process
step: set-lop
name: Set loss-of-pay days
who: [hr, admin]
starts: true
page: payroll
ask:
  - { field: employee, label: Employee, type: choice, required: true, options-from: { collection: employees, value: empCode, label: "{{firstName}} {{lastName}}" } }
  - { field: days, label: Loss-of-pay days, type: number, required: true }
  - { field: month, label: Payroll month, type: month, default: "{{month}}", required: true }
  - { field: note, label: Note, type: text }
when:
  - "inputs.days >= 0"
  - "inputs.days <= 31"
do:
  - lookup: { collection: employees, where: { empCode: "{{inputs.employee}}" }, as: emp }
  - stop: { text: "{{emp.firstName}} {{emp.lastName}} has no pay group: set it on the Employees page first", if: "emp.payGroupCode missing" }
  - lookup: { collection: payrollPeriods, where: { month: "{{inputs.month}}", payGroupCode: "{{emp.payGroupCode}}" }, as: period }
  - stop: { text: "Payroll for {{inputs.month}} ({{emp.payGroupCode}}) is {{period.status}}: it can't change now", if: "period.status in [Locked, Paid]" }
  - update: { collection: payrollPeriods, where: { month: "{{inputs.month}}", payGroupCode: "{{emp.payGroupCode}}", status: Processed }, data: { status: Open } }
  - upsert:
      collection: payrollInputs
      where: { month: "{{inputs.month}}", employeeId: "{{emp.empCode}}", type: LOP }
      data:
        payGroupCode: "{{emp.payGroupCode}}"
        employeeName: { join: ["{{emp.firstName}}", "{{emp.lastName}}"] }
        code: LOP
        days: { number: "{{inputs.days}}" }
        note: "{{inputs.note}}"
        source: Command Centre
        enteredBy: "{{user.name}}"
        enteredOn: "{{today}}"
if-fails: "If the month is locked, the days can't change. Correct the next month with an arrear or a recovery."
say:
  - "add {days} lop days for {employee} [for {month}]"
  - "add {days} days lop for {employee} [for {month}]"
  - "set {days} days lop for {employee} [for {month}]"
  - "{days} days loss of pay for {employee} [for {month}]"
  - "{days} days lop for {employee} [for {month}]"
```

## Reports

In the Command Centre, type a report's name, for example `salary register for December` or `payroll inputs for this month only code, name, component and amount`. You can also download the report as Excel. The saved reports are:

- **Salary register**: every employee's earnings, deductions, gross, net and employer cost for a processed month.
- **Payroll inputs**: the inputs entered for a month.
- **PF contributions**: employee and employer PF for India.
- **Employee master**, **Leave requests** and **Expense claims**.
