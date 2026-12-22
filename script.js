/**
 * EnrollIQ — Premium Student Enrollment Management System
 * Tech Stack: HTML5, CSS3, Vanilla JS, jQuery, AJAX, Login2Explore jpdb-commons.js, JsonPowerDB, Chart.js
 */
(function (window, document, $) {
  "use strict";

  const SESSION_CONFIG_KEY = "enrolliq_jpdb_session_config";
  const DEFAULT_CONFIG = {
    baseUrl: "https://api.login2explore.com:5577",
    dbName: "SCHOOL-DB",
    relName: "STUDENT-TABLE",
    primaryKey: "Roll-No",
    token: ""
  };

  const PAGE_META = {
    dashboard: {
      title: "Dashboard",
      subtitle: "Real-time student records synced with JsonPowerDB"
    },
    enrollment: {
      title: "Student Enrollment",
      subtitle: "Create, lookup, update, and remove student records"
    },
    manage: {
      title: "Manage Students",
      subtitle: "Browse, search, switch Table/Card views, and manage profiles"
    },
    profile: {
      title: "Student Profile",
      subtitle: "Live student record retrieved from JsonPowerDB"
    },
    analytics: {
      title: "Analytics",
      subtitle: "Enrollment trends and class distributions computed from live records"
    },
    about: {
      title: "About Project",
      subtitle: "Architecture, schema, and JsonPowerDB integration overview"
    }
  };

  const AVATAR_GRADIENTS = [
    "linear-gradient(135deg, #8B5CF6, #22D3EE)",
    "linear-gradient(135deg, #A855F7, #EC4899)",
    "linear-gradient(135deg, #06B6D4, #10B981)",
    "linear-gradient(135deg, #6366F1, #A855F7)",
    "linear-gradient(135deg, #3B82F6, #22D3EE)"
  ];

  const AppState = {
    config: loadInitialConfig(),
    currentPage: "dashboard",
    previousPage: "manage",
    students: [], // Array of { rec_no, record: { Roll-No, Full-Name, Class, Birth-Date, Address, Enrollment-Date }, created, updated }
    isLoadingStudents: false,
    lastError: null,
    editingRecNo: null,
    activeProfileRollNo: null,
    activeProfileRecNo: null,
    pendingDelete: null, // { recNo, rollNo, fullName, source }
    manageView: "table",
    manageSearch: "",
    manageClassFilter: "",
    currentPageNumber: 1,
    pageSize: 12,
    notifications: [],
    charts: {
      growth: null,
      distribution: null
    }
  };

  /* ==========================================================================
     1. CONFIGURATION & TOKEN HELPERS
     ========================================================================== */
  function loadInitialConfig() {
    const baseCfg = Object.assign({}, DEFAULT_CONFIG, window.ENROLLIQ_CONFIG || {});
    if (baseCfg.token === "YOUR_JPDB_CONNECTION_TOKEN") {
      baseCfg.token = "";
    }
    try {
      const saved = window.sessionStorage.getItem(SESSION_CONFIG_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return Object.assign({}, baseCfg, parsed);
      }
    } catch (err) {
      console.warn("Unable to read session config:", err);
    }
    return baseCfg;
  }

  function saveSessionConfig(newCfg) {
    AppState.config = Object.assign({}, AppState.config, newCfg);
    try {
      window.sessionStorage.setItem(SESSION_CONFIG_KEY, JSON.stringify(AppState.config));
    } catch (err) {
      console.warn("Unable to persist session config:", err);
    }
    updateConnectionUI();
  }

  function clearSessionToken() {
    AppState.config.token = "";
    try {
      window.sessionStorage.removeItem(SESSION_CONFIG_KEY);
    } catch (err) {
      console.warn("Unable to clear session config:", err);
    }
    updateConnectionUI();
  }

  function isTokenConfigured() {
    const token = (AppState.config.token || "").trim();
    return Boolean(token && token !== "YOUR_JPDB_CONNECTION_TOKEN");
  }

  function updateConnectionUI(connectionState) {
    const configured = isTokenConfigured();
    const $dots = $("#sidebar-status-dot, #header-status-dot");
    $dots.removeClass("connected error");

    if (!configured) {
      $("#sidebar-status-text").text("Token Required");
      $("#header-status-label").text("Setup Token");
      $("#token-warning-banner").removeClass("hidden");
      return;
    }

    $("#token-warning-banner").addClass("hidden");

    if (connectionState === "error") {
      $dots.addClass("error");
      $("#sidebar-status-text").text("Connection Error");
      $("#header-status-label").text("Auth / Network Error");
    } else {
      $dots.addClass("connected");
      $("#sidebar-status-text").text("JPDB Connected");
      $("#header-status-label").text("Connected");
    }
  }

  /* ==========================================================================
     2. JSONPOWERDB INTEGRATION LAYER (jpdb-commons.js + jQuery AJAX)
     ========================================================================== */
  function assertJpdbLibrary() {
    const requiredFns = [
      "createPUTRequest",
      "createGET_BY_KEYRequest",
      "createUPDATERecordRequest",
      "createREMOVERecordRequest",
      "createGETALLRecordRequest"
    ];
    for (let i = 0; i < requiredFns.length; i++) {
      if (typeof window[requiredFns[i]] !== "function") {
        throw new Error(
          "Official Login2Explore jpdb-commons.js failed to load. Check internet access or script include."
        );
      }
    }
  }

  function parseJpdbJson(raw) {
    if (typeof raw === "string") {
      return JSON.parse(raw);
    }
    return raw;
  }

  function parseJpdbDataPayload(res) {
    if (!res || res.data === undefined || res.data === null || res.data === "") {
      return null;
    }
    return typeof res.data === "string" ? JSON.parse(res.data) : res.data;
  }

  function redactTokenForPreview(reqStr) {
    try {
      const parsed = JSON.parse(reqStr);
      if (parsed.token) {
        parsed.token = "•••••••• (configured)";
      }
      return JSON.stringify(parsed, null, 2);
    } catch (e) {
      return reqStr;
    }
  }

  function updateCommandPreview(reqStr) {
    $("#last-jpdb-command").text(redactTokenForPreview(reqStr));
  }

  function jpdbAjaxPost(endpoint, reqString) {
    return new Promise((resolve, reject) => {
      if (!isTokenConfigured()) {
        reject(new Error("JsonPowerDB connection token is not configured."));
        return;
      }

      updateCommandPreview(reqString);
      const cleanBase = AppState.config.baseUrl.replace(/\/+$/, "");

      $.ajax({
        url: cleanBase + endpoint,
        type: "POST",
        data: reqString,
        dataType: "text",
        timeout: 15000
      })
        .done((rawText) => {
          try {
            const res = parseJpdbJson(rawText);
            if (res && Number(res.status) === 401) {
              updateConnectionUI("error");
              reject(new Error("Unauthorized (401): Invalid JsonPowerDB connection token."));
              return;
            }
            updateConnectionUI("connected");
            resolve(res);
          } catch (parseErr) {
            reject(new Error("Invalid JSON response received from JsonPowerDB."));
          }
        })
        .fail((jqXHR, textStatus) => {
          updateConnectionUI("error");
          const detail =
            textStatus === "timeout"
              ? "Request to JsonPowerDB timed out."
              : "Network or CORS error while communicating with JsonPowerDB (" +
                (jqXHR.status || textStatus) +
                ").";
          reject(new Error(detail));
        });
    });
  }

  async function jpdbGetByKey(rollNo) {
    assertJpdbLibrary();
    const { token, dbName, relName } = AppState.config;
    const keyObj = JSON.stringify({ "Roll-No": rollNo });
    const reqStr = window.createGET_BY_KEYRequest(token, dbName, relName, keyObj, true, true);
    const res = await jpdbAjaxPost("/api/irl", reqStr);

    if (Number(res.status) === 200) {
      const dataObj = parseJpdbDataPayload(res);
      if (dataObj && dataObj.record) {
        return {
          found: true,
          rec_no: dataObj.rec_no,
          record: dataObj.record,
          created: dataObj.created || null,
          updated: dataObj.updated || null
        };
      }
    }

    if (Number(res.status) === 400) {
      return { found: false, message: res.message || "Record not found" };
    }

    throw new Error(res.message || "Unexpected response during GET_BY_KEY.");
  }

  async function jpdbPutStudent(studentObj) {
    assertJpdbLibrary();
    const { token, dbName, relName } = AppState.config;
    const reqStr = window.createPUTRequest(token, JSON.stringify(studentObj), dbName, relName);
    const res = await jpdbAjaxPost("/api/iml", reqStr);

    if (Number(res.status) === 200) {
      return res;
    }
    throw new Error(res.message || "Failed to insert student record (PUT).");
  }

  async function jpdbUpdateStudent(recNo, studentObj) {
    assertJpdbLibrary();
    const { token, dbName, relName } = AppState.config;
    const reqStr = window.createUPDATERecordRequest(
      token,
      JSON.stringify(studentObj),
      dbName,
      relName,
      Number(recNo)
    );
    const res = await jpdbAjaxPost("/api/iml", reqStr);

    if (Number(res.status) === 200) {
      return res;
    }
    throw new Error(res.message || "Failed to update student record (UPDATE).");
  }

  async function jpdbRemoveStudent(recNo) {
    assertJpdbLibrary();
    const { token, dbName, relName } = AppState.config;
    const reqStr = window.createREMOVERecordRequest(token, dbName, relName, Number(recNo));
    const res = await jpdbAjaxPost("/api/iml", reqStr);

    if (Number(res.status) === 200) {
      return res;
    }
    throw new Error(res.message || "Failed to delete student record (REMOVE).");
  }

  async function jpdbGetAllStudents() {
    assertJpdbLibrary();
    const { token, dbName, relName } = AppState.config;
    const pageSize = 100;
    let pageNo = 1;
    let totalRecords = Infinity;
    const collected = [];

    while (collected.length < totalRecords) {
      const reqStr = window.createGETALLRecordRequest(
        token,
        dbName,
        relName,
        pageNo,
        pageSize,
        true,
        true
      );
      const res = await jpdbAjaxPost("/api/irl", reqStr);

      if (Number(res.status) === 400) {
        const msg = String(res.message || "").toUpperCase();
        // Fresh database/relation with zero records returns 400 DATA/RELATION/DB NOT FOUND
        if (
          msg.includes("DATA NOT FOUND") ||
          msg.includes("RELATION NOT FOUND") ||
          msg.includes("DB NOT FOUND") ||
          msg.includes("EOF") ||
          msg.includes("EMPTY")
        ) {
          break;
        }
        throw new Error(res.message || "Unable to fetch records via GET_ALL.");
      }

      if (Number(res.status) !== 200) {
        throw new Error(res.message || "Unexpected status returned by GET_ALL.");
      }

      const dataObj = parseJpdbDataPayload(res);
      if (!dataObj || !Array.isArray(dataObj.json_records)) {
        break;
      }

      totalRecords = Number(dataObj.total_records || dataObj.json_records.length);
      dataObj.json_records.forEach((item) => {
        if (item && item.record) {
          collected.push({
            rec_no: item.rec_no,
            record: item.record,
            created: item.created || null,
            updated: item.updated || null
          });
        }
      });

      if (dataObj.json_records.length < pageSize || collected.length >= totalRecords) {
        break;
      }
      pageNo += 1;
    }

    // Sort newest first by rec_no descending
    collected.sort((a, b) => Number(b.rec_no || 0) - Number(a.rec_no || 0));
    return collected;
  }

  /* ==========================================================================
     3. UTILITY, SANITIZATION & NOTIFICATIONS
     ========================================================================== */
  function escapeHtml(value) {
    return String(value === undefined || value === null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getInitials(name) {
    const parts = String(name || "ST")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (parts.length === 0) return "ST";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function getAvatarGradient(seedStr) {
    let hash = 0;
    const str = String(seedStr || "");
    for (let i = 0; i < str.length; i++) {
      hash = (hash * 31 + str.charCodeAt(i)) % AVATAR_GRADIENTS.length;
    }
    return AVATAR_GRADIENTS[Math.abs(hash)];
  }

  function formatDisplayDate(dateStr) {
    if (!dateStr) return "—";
    const parsed = new Date(dateStr + "T00:00:00");
    if (Number.isNaN(parsed.getTime())) return dateStr;
    return parsed.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric"
    });
  }

  function showToast(message, type) {
    const toastType = type || "info";
    const $toast = $("<div>")
      .addClass("toast " + toastType)
      .text(message);
    $("#toast-container").append($toast);
    setTimeout(() => {
      $toast.fadeOut(220, function () {
        $(this).remove();
      });
    }, 3800);
  }

  function addNotification(message) {
    const timestamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    AppState.notifications.unshift({ message, timestamp });
    if (AppState.notifications.length > 15) {
      AppState.notifications.pop();
    }
    renderNotifications();
  }

  function renderNotifications() {
    const $list = $("#notification-list");
    const $dot = $("#notification-dot");
    if (AppState.notifications.length === 0) {
      $dot.addClass("hidden");
      $list.html('<p class="muted-empty">No recent database activity yet.</p>');
      return;
    }

    $dot.removeClass("hidden");
    const html = AppState.notifications
      .map(
        (n) => `
        <div class="notif-item">
          <div>${escapeHtml(n.message)}</div>
          <span class="notif-time">${escapeHtml(n.timestamp)}</span>
        </div>`
      )
      .join("");
    $list.html(html);
  }

  /* ==========================================================================
     4. NAVIGATION & FORM MOUNTING
     ========================================================================== */
  function mountEnrollmentForm(targetPage) {
    const $card = $("#enrollment-card");
    if (targetPage === "dashboard") {
      $("#enrollment-form-mount-dashboard").append($card);
    } else if (targetPage === "enrollment") {
      $("#enrollment-form-mount-page").append($card);
    }
  }

  function navigateTo(pageName) {
    if (!PAGE_META[pageName]) return;

    if (AppState.currentPage !== "profile" && pageName === "profile") {
      AppState.previousPage = AppState.currentPage;
    }
    AppState.currentPage = pageName;

    $(".page-section").removeClass("active");
    $("#page-" + pageName).addClass("active");

    $(".nav-item").removeClass("active");
    const navHighlight = pageName === "profile" ? "manage" : pageName;
    $('.nav-item[data-page="' + navHighlight + '"]').addClass("active");

    $("#topbar-title").text(PAGE_META[pageName].title);
    $("#topbar-subtitle").text(PAGE_META[pageName].subtitle);

    if (pageName === "dashboard" || pageName === "enrollment") {
      mountEnrollmentForm(pageName);
    }

    if (pageName === "manage") {
      renderManageStudents();
    } else if (pageName === "analytics") {
      renderAnalytics();
    }

    closeMobileSidebar();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function openMobileSidebar() {
    $("#sidebar").addClass("open");
    $("#sidebar-backdrop").addClass("open");
  }

  function closeMobileSidebar() {
    $("#sidebar").removeClass("open");
    $("#sidebar-backdrop").removeClass("open");
  }

  /* ==========================================================================
     5. FORM VALIDATION & CRUD HANDLERS
     ========================================================================== */
  function getFormValues() {
    return {
      "Roll-No": $("#rollNo").val().trim(),
      "Full-Name": $("#fullName").val().trim(),
      "Class": $("#studentClass").val().trim(),
      "Birth-Date": $("#birthDate").val().trim(),
      "Address": $("#address").val().trim(),
      "Enrollment-Date": $("#enrollmentDate").val().trim()
    };
  }

  function clearFormErrors() {
    $("#student-enrollment-form input").removeClass("is-invalid");
    $(".field-error").text("");
    $("#form-feedback-banner").addClass("hidden").removeClass("info success error").text("");
  }

  function setFieldError(inputId, errorId, message) {
    $("#" + inputId).addClass("is-invalid");
    $("#" + errorId).text(message);
  }

  function showFormBanner(message, type) {
    $("#form-feedback-banner")
      .removeClass("hidden info success error")
      .addClass(type)
      .text(message);
  }

  function validateStudentForm(values) {
    clearFormErrors();
    let valid = true;
    let firstInvalidId = null;

    if (!values["Roll-No"]) {
      setFieldError("rollNo", "err-rollNo", "Roll-No is required.");
      firstInvalidId = firstInvalidId || "rollNo";
      valid = false;
    } else if (!/^[A-Za-z0-9_-]{1,30}$/.test(values["Roll-No"])) {
      setFieldError("rollNo", "err-rollNo", "Use letters, numbers, '-' or '_' only (max 30 chars).");
      firstInvalidId = firstInvalidId || "rollNo";
      valid = false;
    }

    if (!values["Full-Name"]) {
      setFieldError("fullName", "err-fullName", "Full-Name is required.");
      firstInvalidId = firstInvalidId || "fullName";
      valid = false;
    } else if (values["Full-Name"].length < 2) {
      setFieldError("fullName", "err-fullName", "Full-Name must be at least 2 characters.");
      firstInvalidId = firstInvalidId || "fullName";
      valid = false;
    }

    if (!values["Class"]) {
      setFieldError("studentClass", "err-studentClass", "Class is required.");
      firstInvalidId = firstInvalidId || "studentClass";
      valid = false;
    }

    if (!values["Birth-Date"]) {
      setFieldError("birthDate", "err-birthDate", "Birth-Date is required.");
      firstInvalidId = firstInvalidId || "birthDate";
      valid = false;
    } else {
      const todayStr = new Date().toISOString().split("T")[0];
      if (values["Birth-Date"] > todayStr) {
        setFieldError("birthDate", "err-birthDate", "Birth-Date cannot be in the future.");
        firstInvalidId = firstInvalidId || "birthDate";
        valid = false;
      }
    }

    if (!values["Address"]) {
      setFieldError("address", "err-address", "Address is required.");
      firstInvalidId = firstInvalidId || "address";
      valid = false;
    } else if (values["Address"].length < 4) {
      setFieldError("address", "err-address", "Please enter a complete address.");
      firstInvalidId = firstInvalidId || "address";
      valid = false;
    }

    if (!values["Enrollment-Date"]) {
      setFieldError("enrollmentDate", "err-enrollmentDate", "Enrollment-Date is required.");
      firstInvalidId = firstInvalidId || "enrollmentDate";
      valid = false;
    } else if (values["Birth-Date"] && values["Enrollment-Date"] < values["Birth-Date"]) {
      setFieldError(
        "enrollmentDate",
        "err-enrollmentDate",
        "Enrollment-Date cannot precede Birth-Date."
      );
      firstInvalidId = firstInvalidId || "enrollmentDate";
      valid = false;
    }

    if (!valid && firstInvalidId) {
      $("#" + firstInvalidId).trigger("focus");
    }
    return valid;
  }

  function setFormModeNew() {
    AppState.editingRecNo = null;
    $("#rollNo").prop("disabled", false);
    $("#btn-save").prop("disabled", false);
    $("#btn-change").prop("disabled", true);
    $("#btn-delete").prop("disabled", true);
    $("#form-mode-badge").removeClass("mode-edit").addClass("mode-new").text("New Entry");
  }

  function setFormModeEdit(recNo, record) {
    AppState.editingRecNo = recNo;
    $("#rollNo").val(record["Roll-No"] || "").prop("disabled", true);
    $("#fullName").val(record["Full-Name"] || "");
    $("#studentClass").val(record["Class"] || "");
    $("#birthDate").val(record["Birth-Date"] || "");
    $("#address").val(record["Address"] || "");
    $("#enrollmentDate").val(record["Enrollment-Date"] || "");

    $("#btn-save").prop("disabled", true);
    $("#btn-change").prop("disabled", false);
    $("#btn-delete").prop("disabled", false);
    $("#form-mode-badge")
      .removeClass("mode-new")
      .addClass("mode-edit")
      .text("Editing #rec " + recNo);
  }

  function resetEnrollmentForm(focusRoll) {
    const formEl = document.getElementById("student-enrollment-form");
    if (formEl) formEl.reset();
    clearFormErrors();
    setFormModeNew();
    if (focusRoll) {
      $("#rollNo").trigger("focus");
    }
  }

  async function lookupRollNoInForm() {
    const rollNo = $("#rollNo").val().trim();
    if (!rollNo) return;

    if (!isTokenConfigured()) {
      showFormBanner("Configure your JsonPowerDB connection token first to lookup Roll-No.", "info");
      return;
    }

    try {
      showFormBanner("Checking Roll-No '" + rollNo + "' in JsonPowerDB...", "info");
      const result = await jpdbGetByKey(rollNo);
      if (result.found) {
        clearFormErrors();
        setFormModeEdit(result.rec_no, result.record);
        showFormBanner(
          "Existing student found for Roll-No '" + rollNo + "'. Use CHANGE to update or DELETE to remove.",
          "info"
        );
      } else {
        setFormModeNew();
        showFormBanner(
          "Roll-No '" + rollNo + "' is available. Fill in remaining details and click SAVE.",
          "success"
        );
      }
    } catch (err) {
      showFormBanner(err.message, "error");
      showToast(err.message, "error");
    }
  }

  async function handleSaveStudent() {
    if (!isTokenConfigured()) {
      openSettingsModal();
      showToast("Please configure your JsonPowerDB token first.", "error");
      return;
    }

    const values = getFormValues();
    if (!validateStudentForm(values)) return;

    const $btn = $("#btn-save");
    $btn.prop("disabled", true);

    try {
      // Duplicate Roll-No verification against JsonPowerDB
      const existing = await jpdbGetByKey(values["Roll-No"]);
      if (existing.found) {
        setFieldError(
          "rollNo",
          "err-rollNo",
          "Duplicate Roll-No: Student '" + values["Roll-No"] + "' already exists."
        );
        showFormBanner(
          "Cannot SAVE duplicate Roll-No '" + values["Roll-No"] + "'. Loaded existing record for editing.",
          "error"
        );
        setFormModeEdit(existing.rec_no, existing.record);
        showToast("Duplicate Roll-No detected.", "error");
        return;
      }

      await jpdbPutStudent(values);
      showToast("Student '" + values["Full-Name"] + "' saved to JsonPowerDB.", "success");
      addNotification("Enrolled student " + values["Full-Name"] + " (Roll-No: " + values["Roll-No"] + ")");
      resetEnrollmentForm(true);
      await refreshAllData({ silent: true });
    } catch (err) {
      showFormBanner(err.message, "error");
      showToast(err.message, "error");
      $btn.prop("disabled", false);
    }
  }

  async function handleChangeStudent() {
    if (!isTokenConfigured()) {
      openSettingsModal();
      return;
    }

    const values = getFormValues();
    if (!validateStudentForm(values)) return;

    if (!AppState.editingRecNo) {
      showFormBanner("Lookup an existing Roll-No before clicking CHANGE.", "error");
      return;
    }

    const $btn = $("#btn-change");
    $btn.prop("disabled", true);

    try {
      await jpdbUpdateStudent(AppState.editingRecNo, values);
      showToast("Updated record for Roll-No '" + values["Roll-No"] + "'.", "success");
      addNotification("Updated student " + values["Full-Name"] + " (Roll-No: " + values["Roll-No"] + ")");
      resetEnrollmentForm(true);
      await refreshAllData({ silent: true });
    } catch (err) {
      showFormBanner(err.message, "error");
      showToast(err.message, "error");
      $btn.prop("disabled", false);
    }
  }

  function promptDeleteConfirmation(recNo, rollNo, fullName, source) {
    AppState.pendingDelete = { recNo, rollNo, fullName, source };
    $("#delete-modal-message").html(
      "Are you sure you want to permanently remove <strong>" +
        escapeHtml(fullName || "this student") +
        "</strong> (Roll-No: <code>" +
        escapeHtml(rollNo) +
        "</code>) from <code>STUDENT-TABLE</code>?"
    );
    $("#delete-modal").removeClass("hidden");
  }

  async function executeConfirmedDelete() {
    if (!AppState.pendingDelete) return;
    const { recNo, rollNo, fullName, source } = AppState.pendingDelete;

    const $confirmBtn = $("#confirm-delete-btn").prop("disabled", true);
    try {
      await jpdbRemoveStudent(recNo);
      $("#delete-modal").addClass("hidden");
      showToast("Deleted student Roll-No '" + rollNo + "'.", "success");
      addNotification("Deleted student " + (fullName || rollNo) + " (Roll-No: " + rollNo + ")");

      if (source === "form" || AppState.editingRecNo === recNo) {
        resetEnrollmentForm(true);
      }

      if (AppState.currentPage === "profile" && AppState.activeProfileRollNo === rollNo) {
        navigateTo("manage");
      }

      AppState.pendingDelete = null;
      await refreshAllData({ silent: true });
    } catch (err) {
      showToast(err.message, "error");
    } finally {
      $confirmBtn.prop("disabled", false);
    }
  }

  function loadStudentIntoForm(studentItem, targetPage) {
    const rec = studentItem.record || {};
    clearFormErrors();
    setFormModeEdit(studentItem.rec_no, rec);
    navigateTo(targetPage || "enrollment");
    showFormBanner("Editing Roll-No '" + rec["Roll-No"] + "'. Modify fields and click CHANGE.", "info");
  }

  /* ==========================================================================
     6. GLOBAL DATA SYNC & COMPUTED METRICS
     ========================================================================== */
  function calculateDashboardStats(students) {
    const now = new Date();
    const curYear = now.getFullYear();
    const curMonth = now.getMonth();

    let newThisMonth = 0;
    students.forEach((item) => {
      const enrollDate = item.record && item.record["Enrollment-Date"];
      if (!enrollDate) return;
      const d = new Date(enrollDate + "T00:00:00");
      if (!Number.isNaN(d.getTime()) && d.getFullYear() === curYear && d.getMonth() === curMonth) {
        newThisMonth += 1;
      }
    });

    return {
      totalStudents: students.length,
      newThisMonth
    };
  }

  async function refreshAllData(options) {
    const opts = options || {};
    if (!isTokenConfigured()) {
      AppState.students = [];
      AppState.lastError = null;
      updateConnectionUI();
      renderAllViews();
      return;
    }

    AppState.isLoadingStudents = true;
    AppState.lastError = null;
    renderManageLoadingState();
    if (AppState.currentPage === "analytics") {
      $("#analytics-loading").removeClass("hidden");
      $("#analytics-content, #analytics-empty").addClass("hidden");
    }

    try {
      const records = await jpdbGetAllStudents();
      AppState.students = records;
      AppState.lastError = null;
      renderAllViews();
      if (!opts.silent) {
        showToast("Synced " + records.length + " record(s) from JsonPowerDB.", "info");
      }
    } catch (err) {
      AppState.lastError = err.message;
      renderAllViews();
      if (!opts.silent) {
        showToast(err.message, "error");
      }
    } finally {
      AppState.isLoadingStudents = false;
    }
  }

  function renderAllViews() {
    renderDashboard();
    populateClassFilter();
    renderManageStudents();
    renderAnalytics();
    $("#sidebar-student-badge").text(AppState.students.length);
  }

  /* ==========================================================================
     7. DASHBOARD RENDERING
     ========================================================================== */
  function renderDashboard() {
    if (!isTokenConfigured()) {
      $("#dash-total-students").text("—");
      $("#dash-new-month").text("—");
      $("#dash-total-sub").text("Connect token to sync");
      $("#dash-month-sub").text("Awaiting JsonPowerDB connection");
      $("#recent-students-container").html(
        '<p class="muted-empty">Configure your JsonPowerDB connection token to load live student records.</p>'
      );
      return;
    }

    if (AppState.lastError) {
      $("#dash-total-students").text("!");
      $("#dash-new-month").text("!");
      $("#recent-students-container").html(
        '<p class="muted-empty">' + escapeHtml(AppState.lastError) + "</p>"
      );
      return;
    }

    const stats = calculateDashboardStats(AppState.students);
    $("#dash-total-students").text(stats.totalStudents);
    $("#dash-new-month").text(stats.newThisMonth);
    $("#dash-total-sub").text("Live records in STUDENT-TABLE");
    $("#dash-month-sub").text(
      new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" })
    );

    const recent = AppState.students.slice(0, 5);
    if (recent.length === 0) {
      $("#recent-students-container").html(
        '<p class="muted-empty">No student records in SCHOOL-DB yet. Use the form to add your first student.</p>'
      );
      return;
    }

    const html = recent
      .map((item) => {
        const rec = item.record;
        const initials = getInitials(rec["Full-Name"]);
        const grad = getAvatarGradient(rec["Roll-No"]);
        return `
          <div class="recent-item" data-roll="${escapeHtml(rec["Roll-No"])}" role="button" tabindex="0">
            <div class="avatar-circle" style="background:${grad}">${escapeHtml(initials)}</div>
            <div class="recent-info">
              <strong>${escapeHtml(rec["Full-Name"])}</strong>
              <span>Roll No: ${escapeHtml(rec["Roll-No"])} • Enrolled ${escapeHtml(
          formatDisplayDate(rec["Enrollment-Date"])
        )}</span>
            </div>
            <span class="class-chip">${escapeHtml(rec["Class"])}</span>
          </div>`;
      })
      .join("");

    $("#recent-students-container").html(html);
  }

  /* ==========================================================================
     8. MANAGE STUDENTS (SEARCH, FILTER, TABLE/CARD VIEW, PAGINATION)
     ========================================================================== */
  function populateClassFilter() {
    const classes = Array.from(
      new Set(
        AppState.students
          .map((s) => (s.record && s.record["Class"] ? s.record["Class"].trim() : ""))
          .filter(Boolean)
      )
    ).sort();

    const $select = $("#manage-class-filter");
    const prev = AppState.manageClassFilter;
    $select.html('<option value="">All Classes</option>');
    classes.forEach((cls) => {
      $select.append($("<option>").val(cls).text(cls));
    });
    if (classes.includes(prev)) {
      $select.val(prev);
    } else {
      AppState.manageClassFilter = "";
    }
  }

  function getFilteredStudents() {
    const q = AppState.manageSearch.trim().toLowerCase();
    const cls = AppState.manageClassFilter;

    return AppState.students.filter((item) => {
      const rec = item.record || {};
      const matchClass = !cls || (rec["Class"] || "") === cls;
      if (!matchClass) return false;
      if (!q) return true;
      const roll = String(rec["Roll-No"] || "").toLowerCase();
      const name = String(rec["Full-Name"] || "").toLowerCase();
      return roll.includes(q) || name.includes(q);
    });
  }

  function renderManageLoadingState() {
    $("#manage-loading").removeClass("hidden");
    $("#manage-error, #manage-empty, #manage-table-view, #manage-cards-view, #manage-pagination").addClass(
      "hidden"
    );
  }

  function renderManageStudents() {
    if (AppState.isLoadingStudents) {
      renderManageLoadingState();
      return;
    }

    $("#manage-loading, #manage-error, #manage-empty, #manage-table-view, #manage-cards-view, #manage-pagination").addClass(
      "hidden"
    );

    if (!isTokenConfigured()) {
      $("#manage-empty").removeClass("hidden");
      $("#manage-empty-title").text("Connection Token Required");
      $("#manage-empty-msg").text(
        "Configure your JsonPowerDB connection token in Connection Settings to load student records."
      );
      return;
    }

    if (AppState.lastError) {
      $("#manage-error").removeClass("hidden");
      $("#manage-error-msg").text(AppState.lastError);
      return;
    }

    const filtered = getFilteredStudents();
    if (filtered.length === 0) {
      $("#manage-empty").removeClass("hidden");
      if (AppState.students.length === 0) {
        $("#manage-empty-title").text("No Student Records Found");
        $("#manage-empty-msg").text("Your STUDENT-TABLE relation is currently empty.");
      } else {
        $("#manage-empty-title").text("No Matching Students");
        $("#manage-empty-msg").text("No records match your current search or class filter.");
      }
      return;
    }

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / AppState.pageSize));
    if (AppState.currentPageNumber > totalPages) {
      AppState.currentPageNumber = totalPages;
    }

    const startIdx = (AppState.currentPageNumber - 1) * AppState.pageSize;
    const pageItems = filtered.slice(startIdx, startIdx + AppState.pageSize);

    if (AppState.manageView === "table") {
      renderStudentsTable(pageItems);
      $("#manage-table-view").removeClass("hidden");
    } else {
      renderStudentCards(pageItems);
      $("#manage-cards-view").removeClass("hidden");
    }

    // Pagination bar
    $("#manage-pagination").removeClass("hidden");
    $("#pagination-info").text(
      "Showing " + (startIdx + 1) + "–" + (startIdx + pageItems.length) + " of " + total + " students"
    );
    $("#page-indicator").text("Page " + AppState.currentPageNumber + " of " + totalPages);
    $("#prev-page-btn").prop("disabled", AppState.currentPageNumber <= 1);
    $("#next-page-btn").prop("disabled", AppState.currentPageNumber >= totalPages);
  }

  function renderStudentsTable(items) {
    const rows = items
      .map((item) => {
        const rec = item.record;
        const roll = escapeHtml(rec["Roll-No"]);
        const name = escapeHtml(rec["Full-Name"]);
        const grad = getAvatarGradient(rec["Roll-No"]);
        const initials = escapeHtml(getInitials(rec["Full-Name"]));
        return `
          <tr data-recno="${item.rec_no}" data-roll="${roll}">
            <td><strong>${roll}</strong></td>
            <td>
              <div class="table-name-cell">
                <span class="avatar-circle" style="width:32px;height:32px;font-size:0.74rem;background:${grad}">${initials}</span>
                <span>${name}</span>
              </div>
            </td>
            <td><span class="class-chip">${escapeHtml(rec["Class"])}</span></td>
            <td>${escapeHtml(formatDisplayDate(rec["Birth-Date"]))}</td>
            <td>${escapeHtml(rec["Address"])}</td>
            <td>${escapeHtml(formatDisplayDate(rec["Enrollment-Date"]))}</td>
            <td>
              <div class="table-actions">
                <button type="button" class="tbl-btn view js-view-student" data-roll="${roll}">View</button>
                <button type="button" class="tbl-btn edit js-edit-student" data-roll="${roll}">Edit</button>
                <button type="button" class="tbl-btn del js-del-student" data-roll="${roll}">Delete</button>
              </div>
            </td>
          </tr>`;
      })
      .join("");

    $("#students-table-body").html(rows);
  }

  function renderStudentCards(items) {
    const cards = items
      .map((item) => {
        const rec = item.record;
        const roll = escapeHtml(rec["Roll-No"]);
        const name = escapeHtml(rec["Full-Name"]);
        const grad = getAvatarGradient(rec["Roll-No"]);
        const initials = escapeHtml(getInitials(rec["Full-Name"]));
        return `
          <article class="student-card js-card-profile" data-roll="${roll}" tabindex="0">
            <div class="student-card-head">
              <div class="avatar-circle" style="background:${grad}">${initials}</div>
              <div class="student-card-title">
                <h4>${name}</h4>
                <span>Roll No: ${roll}</span>
              </div>
              <span class="class-chip">${escapeHtml(rec["Class"])}</span>
            </div>
            <div class="student-card-meta">
              <div><span>Birth Date</span><strong>${escapeHtml(formatDisplayDate(rec["Birth-Date"]))}</strong></div>
              <div><span>Enrolled</span><strong>${escapeHtml(formatDisplayDate(rec["Enrollment-Date"]))}</strong></div>
            </div>
            <div class="student-card-address">${escapeHtml(rec["Address"])}</div>
            <div class="student-card-actions">
              <button type="button" class="tbl-btn edit js-edit-student" data-roll="${roll}">Edit</button>
              <button type="button" class="tbl-btn del js-del-student" data-roll="${roll}">Delete</button>
            </div>
          </article>`;
      })
      .join("");

    $("#manage-cards-view").html(cards);
  }

  /* ==========================================================================
     9. STUDENT PROFILE VIEW (LIVE GET_BY_KEY)
     ========================================================================== */
  async function openStudentProfile(rollNo) {
    if (!rollNo) return;
    AppState.activeProfileRollNo = rollNo;
    navigateTo("profile");

    $("#profile-loading").removeClass("hidden");
    $("#profile-content").addClass("hidden");

    try {
      const result = await jpdbGetByKey(rollNo);
      if (!result.found) {
        showToast("Student Roll-No '" + rollNo + "' no longer exists in JsonPowerDB.", "error");
        navigateTo("manage");
        return;
      }

      AppState.activeProfileRecNo = result.rec_no;
      const rec = result.record;

      $("#profile-avatar")
        .text(getInitials(rec["Full-Name"]))
        .css("background", getAvatarGradient(rec["Roll-No"]));
      $("#profile-class-badge").text("Class " + (rec["Class"] || "—"));
      $("#profile-full-name").text(rec["Full-Name"] || "—");
      $("#profile-roll-no").text(rec["Roll-No"] || "—");
      $("#profile-rec-no").text("JPDB #rec " + result.rec_no);

      $("#detail-roll-no").text(rec["Roll-No"] || "—");
      $("#detail-full-name").text(rec["Full-Name"] || "—");
      $("#detail-class").text(rec["Class"] || "—");
      $("#detail-birth-date").text(formatDisplayDate(rec["Birth-Date"]));
      $("#detail-enroll-date").text(formatDisplayDate(rec["Enrollment-Date"]));
      $("#detail-address").text(rec["Address"] || "—");

      $("#profile-loading").addClass("hidden");
      $("#profile-content").removeClass("hidden");
    } catch (err) {
      showToast(err.message, "error");
      navigateTo("manage");
    }
  }

  /* ==========================================================================
     10. ADVANCED ANALYTICS (CALCULATED EXCLUSIVELY FROM LIVE RECORDS)
     ========================================================================== */
  function destroyAnalyticsCharts() {
    if (AppState.charts.growth) {
      AppState.charts.growth.destroy();
      AppState.charts.growth = null;
    }
    if (AppState.charts.distribution) {
      AppState.charts.distribution.destroy();
      AppState.charts.distribution = null;
    }
  }

  function renderAnalytics() {
    $("#analytics-loading").addClass("hidden");

    if (!isTokenConfigured() || AppState.students.length === 0) {
      $("#analytics-content").addClass("hidden");
      $("#analytics-empty").removeClass("hidden");
      destroyAnalyticsCharts();
      return;
    }

    $("#analytics-empty").addClass("hidden");
    $("#analytics-content").removeClass("hidden");

    const students = AppState.students;
    const stats = calculateDashboardStats(students);

    // Distinct classes & distribution
    const classCounts = {};
    let latestEnrollDate = "";
    let latestStudentName = "";

    students.forEach((item) => {
      const rec = item.record || {};
      const cls = (rec["Class"] || "Unassigned").trim();
      classCounts[cls] = (classCounts[cls] || 0) + 1;

      const eDate = rec["Enrollment-Date"] || "";
      if (eDate && (!latestEnrollDate || eDate > latestEnrollDate)) {
        latestEnrollDate = eDate;
        latestStudentName = rec["Full-Name"] || rec["Roll-No"];
      }
    });

    const classEntries = Object.entries(classCounts).sort((a, b) => b[1] - a[1]);

    $("#ana-total-students").text(students.length);
    $("#ana-new-month").text(stats.newThisMonth);
    $("#ana-classes-count").text(classEntries.length);
    $("#ana-latest-date").text(latestEnrollDate ? formatDisplayDate(latestEnrollDate) : "—");
    $("#ana-latest-student").text(latestStudentName ? "Student: " + latestStudentName : "No date recorded");

    // Insights
    if (classEntries.length > 0) {
      const most = classEntries[0];
      const least = classEntries[classEntries.length - 1];
      $("#insight-most-class").text(most[0] + " (" + most[1] + " students)");
      $("#insight-least-class").text(least[0] + " (" + least[1] + " students)");
    } else {
      $("#insight-most-class").text("—");
      $("#insight-least-class").text("—");
    }
    $("#insight-total-count").text(students.length);

    // Recent Enrollment Activity sorted by Enrollment-Date descending
    const sortedByEnroll = students
      .slice()
      .sort((a, b) =>
        String((b.record && b.record["Enrollment-Date"]) || "").localeCompare(
          String((a.record && a.record["Enrollment-Date"]) || "")
        )
      )
      .slice(0, 4);

    $("#insight-recent-activity").html(
      sortedByEnroll
        .map((item) => {
          const rec = item.record;
          return `
            <div class="activity-mini-row">
              <div>
                <strong>${escapeHtml(rec["Full-Name"])}</strong>
                <span class="text-muted"> • ${escapeHtml(rec["Class"])}</span>
              </div>
              <span class="class-chip">${escapeHtml(formatDisplayDate(rec["Enrollment-Date"]))}</span>
            </div>`;
        })
        .join("")
    );

    // Build Last 6 Months Labels & Counts from Enrollment-Date
    const now = new Date();
    const monthBuckets = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
      const label = d.toLocaleDateString("en-US", { month: "short", year: "2-digit" });
      monthBuckets.push({ key, label, count: 0 });
    }

    students.forEach((item) => {
      const eDate = item.record && item.record["Enrollment-Date"];
      if (!eDate || eDate.length < 7) return;
      const ym = eDate.slice(0, 7);
      const bucket = monthBuckets.find((b) => b.key === ym);
      if (bucket) bucket.count += 1;
    });

    renderCharts(monthBuckets, classEntries);
  }

  function renderCharts(monthBuckets, classEntries) {
    if (typeof window.Chart !== "function") return;
    destroyAnalyticsCharts();

    const growthCtx = document.getElementById("enrollment-growth-chart").getContext("2d");
    const areaGrad = growthCtx.createLinearGradient(0, 0, 0, 260);
    areaGrad.addColorStop(0, "rgba(139, 92, 246, 0.45)");
    areaGrad.addColorStop(1, "rgba(34, 211, 238, 0.02)");

    AppState.charts.growth = new window.Chart(growthCtx, {
      type: "line",
      data: {
        labels: monthBuckets.map((b) => b.label),
        datasets: [
          {
            label: "Enrollments",
            data: monthBuckets.map((b) => b.count),
            borderColor: "#22D3EE",
            backgroundColor: areaGrad,
            fill: true,
            tension: 0.36,
            borderWidth: 2.5,
            pointBackgroundColor: "#8B5CF6",
            pointBorderColor: "#FFFFFF",
            pointRadius: 4.5
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false }
        },
        scales: {
          x: {
            ticks: { color: "#94A3B8" },
            grid: { color: "rgba(148,163,184,0.08)" }
          },
          y: {
            beginAtZero: true,
            ticks: { color: "#94A3B8", precision: 0 },
            grid: { color: "rgba(148,163,184,0.08)" }
          }
        }
      }
    });

    const donutCtx = document.getElementById("class-distribution-chart").getContext("2d");
    const palette = ["#8B5CF6", "#22D3EE", "#A855F7", "#10B981", "#F43F5E", "#F59E0B", "#3B82F6"];
    const total = classEntries.reduce((sum, e) => sum + e[1], 0);

    AppState.charts.distribution = new window.Chart(donutCtx, {
      type: "doughnut",
      data: {
        labels: classEntries.map((e) => e[0]),
        datasets: [
          {
            data: classEntries.map((e) => e[1]),
            backgroundColor: classEntries.map((_, idx) => palette[idx % palette.length]),
            borderColor: "#141B35",
            borderWidth: 3
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: "66%",
        plugins: {
          legend: {
            position: "bottom",
            labels: { color: "#CBD5E1", padding: 14, boxWidth: 12 }
          },
          tooltip: {
            callbacks: {
              label: function (ctx) {
                const count = ctx.parsed || 0;
                const pct = total > 0 ? ((count / total) * 100).toFixed(1) : 0;
                return " " + ctx.label + ": " + count + " (" + pct + "%)";
              }
            }
          }
        }
      }
    });
  }

  /* ==========================================================================
     11. SETTINGS MODAL & EVENT WIRING
     ========================================================================== */
  function openSettingsModal() {
    $("#cfg-base-url").val(AppState.config.baseUrl);
    $("#cfg-db-name").val(AppState.config.dbName);
    $("#cfg-rel-name").val(AppState.config.relName);
    $("#cfg-token").val(isTokenConfigured() ? AppState.config.token : "");
    $("#settings-test-result").addClass("hidden").removeClass("info success error").text("");
    $("#settings-modal").removeClass("hidden");
  }

  function bindEvents() {
    // Navigation
    $(document).on("click", ".nav-item, .nav-trigger", function () {
      const page = $(this).data("page");
      if (page) navigateTo(page);
    });

    $("#sidebar-toggle-btn").on("click", openMobileSidebar);
    $("#sidebar-close-btn, #sidebar-backdrop").on("click", closeMobileSidebar);

    // Quick Action / Hero buttons
    $("#hero-add-student-btn, #quick-add-btn").on("click", function () {
      resetEnrollmentForm(false);
      navigateTo("enrollment");
      setTimeout(() => $("#rollNo").trigger("focus"), 80);
    });

    $("#empty-enroll-btn").on("click", function () {
      resetEnrollmentForm(true);
      navigateTo("enrollment");
    });

    // Global Search -> filter Manage Students
    $("#global-search-input").on("input", function () {
      const val = $(this).val();
      AppState.manageSearch = val;
      AppState.currentPageNumber = 1;
      $("#manage-search-input").val(val);
      $("#clear-manage-search").toggleClass("hidden", !val);
      if (val.trim() && AppState.currentPage !== "manage") {
        navigateTo("manage");
      } else {
        renderManageStudents();
      }
    });

    $(document).on("keydown", function (e) {
      if (e.key === "/" && !$(e.target).is("input, textarea, select")) {
        e.preventDefault();
        $("#global-search-input").trigger("focus");
      }
    });

    // Popovers
    $("#notification-btn").on("click", function (e) {
      e.stopPropagation();
      $("#user-popover").addClass("hidden");
      $("#notification-popover").toggleClass("hidden");
    });

    $("#user-avatar-btn").on("click", function (e) {
      e.stopPropagation();
      $("#notification-popover").addClass("hidden");
      $("#user-popover").toggleClass("hidden");
    });

    $("#clear-notifications-btn").on("click", function () {
      AppState.notifications = [];
      renderNotifications();
    });

    $(document).on("click", function (e) {
      if (!$(e.target).closest(".popover-wrapper").length) {
        $(".popover-panel").addClass("hidden");
      }
    });

    // Form actions
    $("#lookup-roll-btn").on("click", lookupRollNoInForm);
    $("#rollNo").on("blur", function () {
      if (!AppState.editingRecNo && $(this).val().trim() && isTokenConfigured()) {
        lookupRollNoInForm();
      }
    });
    $("#rollNo").on("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        lookupRollNoInForm();
      }
    });

    $("#btn-save").on("click", handleSaveStudent);
    $("#btn-change").on("click", handleChangeStudent);
    $("#btn-delete").on("click", function () {
      const rollNo = $("#rollNo").val().trim();
      const fullName = $("#fullName").val().trim();
      if (!AppState.editingRecNo || !rollNo) {
        showFormBanner("Lookup an existing student first before deleting.", "error");
        return;
      }
      promptDeleteConfirmation(AppState.editingRecNo, rollNo, fullName, "form");
    });
    $("#btn-reset").on("click", function () {
      resetEnrollmentForm(true);
    });

    // Recent records click
    $(document).on("click", ".recent-item", function () {
      const roll = String($(this).data("roll"));
      openStudentProfile(roll);
    });

    // Manage Students search, filter, view switch, pagination
    $("#manage-search-input").on("input", function () {
      const val = $(this).val();
      AppState.manageSearch = val;
      AppState.currentPageNumber = 1;
      $("#global-search-input").val(val);
      $("#clear-manage-search").toggleClass("hidden", !val);
      renderManageStudents();
    });

    $("#clear-manage-search").on("click", function () {
      AppState.manageSearch = "";
      AppState.currentPageNumber = 1;
      $("#manage-search-input, #global-search-input").val("");
      $(this).addClass("hidden");
      renderManageStudents();
    });

    $("#manage-class-filter").on("change", function () {
      AppState.manageClassFilter = $(this).val();
      AppState.currentPageNumber = 1;
      renderManageStudents();
    });

    $(".view-btn").on("click", function () {
      $(".view-btn").removeClass("active");
      $(this).addClass("active");
      AppState.manageView = $(this).data("view");
      renderManageStudents();
    });

    $("#page-size-select").on("change", function () {
      AppState.pageSize = Number($(this).val()) || 12;
      AppState.currentPageNumber = 1;
      renderManageStudents();
    });

    $("#prev-page-btn").on("click", function () {
      if (AppState.currentPageNumber > 1) {
        AppState.currentPageNumber -= 1;
        renderManageStudents();
      }
    });

    $("#next-page-btn").on("click", function () {
      const totalPages = Math.max(1, Math.ceil(getFilteredStudents().length / AppState.pageSize));
      if (AppState.currentPageNumber < totalPages) {
        AppState.currentPageNumber += 1;
        renderManageStudents();
      }
    });

    // Manage row/card actions
    $(document).on("click", ".js-view-student", function (e) {
      e.stopPropagation();
      openStudentProfile(String($(this).data("roll")));
    });

    $(document).on("click", ".js-card-profile", function (e) {
      if ($(e.target).closest("button").length) return;
      openStudentProfile(String($(this).data("roll")));
    });

    $(document).on("click", ".js-edit-student", function (e) {
      e.stopPropagation();
      const roll = String($(this).data("roll"));
      const item = AppState.students.find((s) => s.record && String(s.record["Roll-No"]) === roll);
      if (item) {
        loadStudentIntoForm(item, "enrollment");
      }
    });

    $(document).on("click", ".js-del-student", function (e) {
      e.stopPropagation();
      const roll = String($(this).data("roll"));
      const item = AppState.students.find((s) => s.record && String(s.record["Roll-No"]) === roll);
      if (item) {
        promptDeleteConfirmation(item.rec_no, roll, item.record["Full-Name"], "manage");
      }
    });

    // Student Profile actions
    $("#back-to-students-btn").on("click", function () {
      navigateTo(AppState.previousPage === "dashboard" ? "dashboard" : "manage");
    });

    $("#profile-edit-btn").on("click", function () {
      const roll = AppState.activeProfileRollNo;
      const item = AppState.students.find((s) => s.record && String(s.record["Roll-No"]) === roll);
      if (item) {
        loadStudentIntoForm(item, "enrollment");
      }
    });

    $("#profile-delete-btn").on("click", function () {
      if (!AppState.activeProfileRecNo || !AppState.activeProfileRollNo) return;
      promptDeleteConfirmation(
        AppState.activeProfileRecNo,
        AppState.activeProfileRollNo,
        $("#profile-full-name").text(),
        "profile"
      );
    });

    // Refresh triggers
    $(".refresh-all-btn").on("click", function () {
      refreshAllData({ silent: false });
    });

    // Modals
    $(".open-settings-btn").on("click", function () {
      $(".popover-panel").addClass("hidden");
      openSettingsModal();
    });

    $(".modal-close-btn").on("click", function () {
      const modalId = $(this).data("modal");
      $("#" + modalId).addClass("hidden");
    });

    $(".modal-overlay").on("click", function (e) {
      if (e.target === this) {
        $(this).addClass("hidden");
      }
    });

    $("#confirm-delete-btn").on("click", executeConfirmedDelete);

    $("#btn-clear-token").on("click", function () {
      clearSessionToken();
      $("#cfg-token").val("");
      $("#settings-test-result")
        .removeClass("hidden success error")
        .addClass("info")
        .text("Token cleared from active browser session.");
      AppState.students = [];
      renderAllViews();
    });

    $("#connection-settings-form").on("submit", async function (e) {
      e.preventDefault();
      const baseUrl = $("#cfg-base-url").val().trim() || DEFAULT_CONFIG.baseUrl;
      const dbName = $("#cfg-db-name").val().trim() || DEFAULT_CONFIG.dbName;
      const relName = $("#cfg-rel-name").val().trim() || DEFAULT_CONFIG.relName;
      const token = $("#cfg-token").val().trim();

      if (!token) {
        $("#settings-test-result")
          .removeClass("hidden info success")
          .addClass("error")
          .text("Please enter a valid Login2Explore connection token.");
        return;
      }

      saveSessionConfig({ baseUrl, dbName, relName, token });
      $("#settings-test-result")
        .removeClass("hidden success error")
        .addClass("info")
        .text("Testing connection with JsonPowerDB...");

      const $saveBtn = $("#btn-save-settings").prop("disabled", true);
      try {
        const records = await jpdbGetAllStudents();
        AppState.students = records;
        AppState.lastError = null;
        renderAllViews();
        $("#settings-test-result")
          .removeClass("hidden info error")
          .addClass("success")
          .text("Connected! Loaded " + records.length + " student record(s) from " + dbName + ".");
        addNotification("Connected to JsonPowerDB (" + dbName + " / " + relName + ")");
        setTimeout(() => {
          $("#settings-modal").addClass("hidden");
        }, 700);
      } catch (err) {
        $("#settings-test-result")
          .removeClass("hidden info success")
          .addClass("error")
          .text(err.message);
      } finally {
        $saveBtn.prop("disabled", false);
      }
    });
  }

  /* ==========================================================================
     12. BOOTSTRAP APPLICATION
     ========================================================================== */
  $(document).ready(function () {
    mountEnrollmentForm("dashboard");
    setFormModeNew();
    updateConnectionUI();
    bindEvents();
    renderNotifications();

    if (isTokenConfigured()) {
      refreshAllData({ silent: true });
    } else {
      renderAllViews();
    }
  });
})(window, document, window.jQuery);
