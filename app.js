const senderEmailInput = document.getElementById("senderEmail")
const appPasswordInput = document.getElementById("appPassword")
const csvFileInput = document.getElementById("csvFile")
const manualRecipientsInput = document.getElementById("manualRecipients")
const recipientPreview = document.getElementById("recipientPreview")
const recipientErrors = document.getElementById("recipientErrors")
const subjectInput = document.getElementById("subject")
const editor = document.getElementById("editor")
const attachmentsInput = document.getElementById("attachments")
const sendButton = document.getElementById("sendButton")
const progressBar = document.getElementById("progressBar")
const sentCount = document.getElementById("sentCount")
const failedCount = document.getElementById("failedCount")
const totalCount = document.getElementById("totalCount")
const statusList = document.getElementById("statusList")
const toast = document.getElementById("toast")
const historyTable = document.getElementById("historyTable")
const httpsWarning = document.getElementById("httpsWarning")

let currentRecipients = []
let currentEventSource = null

document.querySelectorAll(".toolbar button").forEach((button) => {
  button.addEventListener("click", () => {
    const command = button.dataset.cmd
    if (command === "createLink") {
      const url = prompt("Enter link URL")
      if (url) {
        document.execCommand(command, false, url)
      }
      return
    }
    document.execCommand(command, false, null)
  })
})

if (location.protocol !== "https:" && location.hostname !== "localhost") {
  httpsWarning.textContent = "Use HTTPS to protect SMTP credentials in transit."
}

csvFileInput.addEventListener("change", async () => {
  if (!csvFileInput.files.length) return
  const text = await csvFileInput.files[0].text()
  const emails = parseCsvEmails(text)
  manualRecipientsInput.value = manualRecipientsInput.value
    ? `${manualRecipientsInput.value}\n${emails.join("\n")}`
    : emails.join("\n")
  updateRecipients()
})

manualRecipientsInput.addEventListener("input", updateRecipients)

sendButton.addEventListener("click", async () => {
  const senderEmail = senderEmailInput.value.trim()
  const appPassword = appPasswordInput.value.trim()
  const subject = subjectInput.value.trim()
  const html = editor.innerHTML.trim()

  const { valid, invalid } = validateRecipients(currentRecipients)
  recipientErrors.textContent = invalid.length ? `Invalid: ${invalid.join(", ")}` : ""

  if (!isValidEmail(senderEmail)) {
    showToast("Please enter a valid Gmail address.")
    return
  }
  if (!appPassword) {
    showToast("App password is required.")
    return
  }
  if (!subject) {
    showToast("Subject is required.")
    return
  }
  if (!html) {
    showToast("Email body is required.")
    return
  }
  if (!valid.length) {
    showToast("Add at least one valid recipient.")
    return
  }

  resetProgress()
  totalCount.textContent = valid.length
  sendButton.disabled = true
  showToast("Sending started.")

  const formData = new FormData()
  formData.append("senderEmail", senderEmail)
  formData.append("appPassword", appPassword)
  formData.append("recipients", JSON.stringify(valid))
  formData.append("subject", subject)
  formData.append("html", html)

  Array.from(attachmentsInput.files || []).forEach((file) => {
    formData.append("attachments", file)
  })

  try {
    const response = await fetch("/api/send", {
      method: "POST",
      body: formData
    })
    const data = await response.json()
    if (!response.ok) {
      showToast(data.error || "Failed to send.")
      sendButton.disabled = false
      return
    }
    if (data.invalidRecipients && data.invalidRecipients.length) {
      recipientErrors.textContent = `Invalid: ${data.invalidRecipients.join(", ")}`
    }
    startStream(data.jobId)
  } catch (error) {
    showToast("Network error.")
    sendButton.disabled = false
  }
})

function updateRecipients() {
  const list = manualRecipientsInput.value
    .split(/[\n,;]/)
    .map((item) => item.trim())
    .filter(Boolean)
  currentRecipients = Array.from(new Set(list))
  const { valid, invalid } = validateRecipients(currentRecipients)
  recipientPreview.innerHTML = ""
  valid.slice(0, 30).forEach((email) => {
    const pill = document.createElement("span")
    pill.className = "pill"
    pill.textContent = email
    recipientPreview.appendChild(pill)
  })
  if (valid.length > 30) {
    const pill = document.createElement("span")
    pill.className = "pill"
    pill.textContent = `+${valid.length - 30} more`
    recipientPreview.appendChild(pill)
  }
  recipientErrors.textContent = invalid.length ? `Invalid: ${invalid.join(", ")}` : ""
}

function validateRecipients(list) {
  const valid = list.filter(isValidEmail)
  const invalid = list.filter((email) => !isValidEmail(email))
  return { valid, invalid }
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

function parseCsvEmails(text) {
  return text
    .split(/\r?\n/)
    .flatMap((line) => line.split(","))
    .map((item) => item.trim())
    .filter((item) => item && isValidEmail(item))
}

function startStream(jobId) {
  if (currentEventSource) {
    currentEventSource.close()
  }
  currentEventSource = new EventSource(`/api/stream/${jobId}`)
  currentEventSource.addEventListener("snapshot", (event) => {
    const payload = JSON.parse(event.data)
    updateProgress(payload.sent, payload.failed, payload.total)
    renderStatus(payload.results || [])
  })
  currentEventSource.addEventListener("update", (event) => {
    const payload = JSON.parse(event.data)
    updateProgress(payload.sent, payload.failed, payload.total)
    if (payload.result) {
      appendStatus(payload.result)
    }
    if (payload.status === "completed") {
      showToast("Sending completed.")
      sendButton.disabled = false
      currentEventSource.close()
      loadHistory()
      appPasswordInput.value = ""
    }
  })
  currentEventSource.addEventListener("error", () => {
    showToast("Live connection lost.")
    sendButton.disabled = false
    currentEventSource.close()
  })
}

function updateProgress(sent, failed, total) {
  sentCount.textContent = sent
  failedCount.textContent = failed
  totalCount.textContent = total
  const percent = total ? Math.round(((sent + failed) / total) * 100) : 0
  progressBar.style.width = `${percent}%`
}

function renderStatus(results) {
  statusList.innerHTML = ""
  results.forEach(appendStatus)
}

function appendStatus(result) {
  const item = document.createElement("div")
  item.className = "status-item"
  const label = document.createElement("span")
  label.textContent = result.email
  const status = document.createElement("span")
  status.textContent = result.status
  status.style.color = result.status === "failed" ? "#e03131" : "#2f9e44"
  item.appendChild(label)
  item.appendChild(status)
  statusList.prepend(item)
}

function resetProgress() {
  sentCount.textContent = "0"
  failedCount.textContent = "0"
  totalCount.textContent = "0"
  progressBar.style.width = "0%"
  statusList.innerHTML = ""
}

function showToast(message) {
  toast.textContent = message
  toast.classList.add("show")
  setTimeout(() => toast.classList.remove("show"), 2400)
}

async function loadHistory() {
  const response = await fetch("/api/history")
  const data = await response.json()
  historyTable.innerHTML = ""
  data.forEach((item) => {
    const row = document.createElement("tr")
    row.innerHTML = `
      <td>${formatDate(item.startTime)}</td>
      <td>${formatDate(item.endTime)}</td>
      <td>${item.senderEmail}</td>
      <td>${item.subject}</td>
      <td>${item.total}</td>
      <td>${item.sent}</td>
      <td>${item.failed}</td>
    `
    historyTable.appendChild(row)
  })
}

function formatDate(value) {
  if (!value) return "-"
  const date = new Date(value)
  return date.toLocaleString()
}

loadHistory()
