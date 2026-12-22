# EnrollIQ — Smart • Secure • Modern

**EnrollIQ** is a dark-mode SaaS Student Enrollment Management System built for the **Login2Xplore JsonPowerDB** course using **HTML5, CSS3, Vanilla JavaScript, jQuery, AJAX, `jpdb-commons.js`, and JsonPowerDB**.

---

## Features

- **Dashboard**: Real-time Total Students and New This Month KPIs, Quick Action card, embedded Student Enrollment Form, and Recent Student Records.
- **Student Enrollment Form**:
  - Exact schema fields: `Roll-No`, `Full-Name`, `Class`, `Birth-Date`, `Address`, `Enrollment-Date`.
  - Required-field validation, date consistency validation, and duplicate `Roll-No` prevention.
  - Automatic `Roll-No` lookup (`GET_BY_KEY`) enabling `SAVE` (PUT), `CHANGE` (UPDATE), `DELETE` (REMOVE), and `RESET`.
- **Manage Students**:
  - Switch seamlessly between **Table View** and **Student Card View**.
  - Search by `Roll-No` or `Full-Name`, filter by `Class`, paginate, refresh, edit, delete, and open detailed profiles.
  - Complete loading, empty, and error states.
- **Student Profile**: Dedicated profile view fetched live via `GET_BY_KEY`, with Edit, Delete, and Back navigation.
- **Advanced Analytics**:
  - KPIs: Total Students, New This Month, Classes Represented, Latest Enrollment.
  - Interactive Chart.js visualizations: **Student Enrollment Growth** (6-month area chart) and **Class-wise Distribution** (donut chart) plus cohort insights—all computed strictly from live JsonPowerDB records.
- **About Project**: Technical overview, database schema, CRUD mapping, and architecture diagram.

---

## Technologies Used

- **Frontend**: HTML5, CSS3 (Glassmorphism + Responsive Grid/Flexbox), Vanilla JavaScript (ES6+)
- **DOM & AJAX**: jQuery 3.7.1, `$.ajax`
- **Database & SDK**: JsonPowerDB REST API, official Login2Explore `jpdb-commons.js`
- **Charts**: Chart.js 4.4.3

> No React, Next.js, Vue, Angular, TypeScript, Node.js, Express, Firebase, Supabase, MongoDB, MySQL, or LocalStorage database replacements are used.

---

## Project Structure

