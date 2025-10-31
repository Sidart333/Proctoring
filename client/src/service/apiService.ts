// frontend/src/services/apiService.ts - Updated for Flask Backend

// import axios from "axios";

// export const API_BASE_URL = "";

// export const API_BASE_URL= "https://q36l13mz.inc1.devtunnels.ms:8000,";    this is local dev tunnel generated url

export const API_BASE_URL = "http://localhost:8000";


interface StageAccessResponse {
  allowed: boolean;
  redirect?: string | number;
  message?: string;
  current_stage?: number;
  token_state?: {
    current_stage: number;
    stages: {
      1: string;
      2: string;
      3: string;
    };
    terminated: boolean;
    completed: boolean;
  };
  session_data?: {
    candidate_name: string;
    duration: number;
    num_questions: number;
    role_subject: string;
    email: string;
  };
}

interface TestConfig {
  token: string;
  candidate_name: string;
  email: string;
  phone: string;
  experience_level: string;
  role_subject: string;
  difficulty: string;
  duration: number;
  num_questions: number;
  created_at: string;
  status: string;
}

interface ViolationData {
  type: string;
  timestamp?: string;
  details?: string;
}

interface InterviewResponse {
  greeting?: string;
  question: string;
  questions_remaining: number;
  response_text: string;
  audio_url: string;
  question_number: number;
  is_complete?: boolean;
}

interface TranscribeResponse {
  transcription: string;
}

interface CredentialsData {
  name: string;
  email: string;
  domain: string;
}

// const client = axios.create({
//   baseURL: API_BASE_URL,
//   withCredentials: true,
// });


class ApiService {
  post(arg0: string, arg1: { reason: string; }) {
    throw new Error('Method not implemented.');
  }
  private async fetchWithAuth(url: string, options: RequestInit = {}) {
    const isFormData = options.body instanceof FormData;

    // Start with our defaults
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };

    // Only set Content-Type if not FormData
    if (!isFormData) {
      headers['Content-Type'] = 'application/json';
    }

    const token = localStorage.getItem("jwt");
    if (token) headers["Authorization"] = `Bearer ${token}`; // ✅ Fixed: Added space after Bearer

    // Merge any extra headers if they exist and are plain object
    if (options.headers && !(options.headers instanceof Headers)) {
      Object.assign(headers, options.headers as Record<string, string>);
    }

    const response = await fetch(`${API_BASE_URL}${url}`, {
      ...options,
      headers,
      // credentials: 'include', // enable if you need Flask sessions
    });

    if(response.status === 401){
      console.warn("Unauthorized or expired token - redirecting to admin login.");
      localStorage.removeItem("jwt");
      if(window.location.pathname.startsWith("/admin")){
        window.location.href = "/admin/login";
      }
      throw new Error("Unauthorized");
    }

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(
        errorData.error ||
        errorData.message ||
        `HTTP error! status: ${response.status}`
      );
    }

    return response.json();
  }


  // ✅ EXISTING FLASK ENDPOINTS (Compatible)

  async processText(text: string) {
    const response = await fetch(`${API_BASE_URL}/api/process_text`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ text }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || errorData.message || `TTS request failed: ${response.status}`);
    }

    return response.json();
  }


  async getTestConfig(token: string): Promise<TestConfig> {
    return this.fetchWithAuth(`/api/test/${token}/config`);
  }
  

  async logAnswer(token: string, question: string, answer: string,) {
    return this.fetchWithAuth(`/api/test/${token}/log-answer`, {
      method: 'POST',
      body: JSON.stringify({ question, answer }),
    });
  }

  async uploadSnapshot(token: string, blob: Blob, kind: 'baseline' | 'cheating' = 'cheating') {
    const fd = new FormData();
    // 👇 field name must be exactly 'snapshot'
    fd.append('snapshot', blob, kind === 'baseline' ? 'baseline.jpg' : `snapshot_${Date.now()}.jpg`);

    return this.fetchWithAuth(`/api/test/${token}/snapshot?kind=${kind}`, {
      method: 'POST',
      body: fd,
    });
  }

  async submitAudioAnswer(token: string, blob: Blob) {
    const formData = new FormData();
    formData.append("file", blob, "answer.webm");

    return this.fetchWithAuth(`/api/test/${token}/submit-audio`, {
      method: "POST",
      body: formData,
    });
  }


 async adminLogin(username: string, password: string) {
    const res = await fetch(`${API_BASE_URL}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });

    if (!res.ok) {
      const errorData = await res.json().catch(() => ({}));
      throw new Error(errorData.error || "Login failed");
    }

    return res.json(); // Expect { token: "<JWT>" }
  }


  async saveCredentials(credentials: CredentialsData) {
    return this.fetchWithAuth('/api/save_credentials', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
  }

  async startInterview(token: string): Promise<InterviewResponse> {
    return this.fetchWithAuth(`/api/test/${token}/start-interview`, {
      method: 'POST',
    });
  }

  async submitTextAnswer(token: string, text: string): Promise<InterviewResponse> {
    return this.fetchWithAuth(`/api/test/${token}/submit-text`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  }

  async transcribeAudio(token: string, audioBlob: Blob): Promise<TranscribeResponse> {
    const formData = new FormData();
    formData.append('file', audioBlob, 'answer.webm');

    const response = await fetch(`${API_BASE_URL}/api/test/${token}/submit-audio`, {
      method: 'POST',
      body: formData
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.error || `HTTP error! status: ${response.status}`);
    }
    return response.json();
  }

  async fetchNextQuestion(token: string): Promise<InterviewResponse> {
    return this.fetchWithAuth(`/api/test/${token}/next-question`, {
      method: 'POST'
    });
  }


  // ✅ TOKEN VALIDATION (Already exists in Flask)
  async checkTokenAccess(token: string, stage: number): Promise<StageAccessResponse> {
    return this.fetchWithAuth(`/api/test/${token}/validate/${stage}`);
  }

  // ❌ MISSING ENDPOINTS - Need to be added to Flask backend
  async updateTokenStage(token: string, stage: number, status: 'in_progress' | 'complete') {
    return this.fetchWithAuth(`/api/test/${token}/update-stage`, {
      method: 'POST',
      body: JSON.stringify({ stage, status }),
    });
  }

  async recordViolation(token: string, violation: ViolationData) {
    return this.fetchWithAuth(`/api/test/${token}/violations`, {
      method: 'POST',
      body: JSON.stringify(violation),
    });
  }

  // async getTestConfig(token: string) {
  //   return this.fetchWithAuth(`/api/test/${token}/config`);
  // }

  async finalizeInterviewEarly(token: string, reason = 'Candidate ended test early') {
    return this.fetchWithAuth(`/api/test/${token}/finalize-early`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  }

  async saveInterview(token: string, interviewData: any): Promise<any> {
    return this.fetchWithAuth(`/api/test/${token}/save-interview`, {
      method: 'POST',
      body: JSON.stringify(interviewData),
    });
  }

  async terminateTest(token: string, reason: string) {
    return this.fetchWithAuth(`/api/test/${token}/terminate`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  }

  async getTestStatus(token: string) {
    return this.fetchWithAuth(`/api/test/${token}/status`);
  }

  async createTest(testData: any) {
    return this.fetchWithAuth('/admin/create-test', {
      method: 'POST',
      body: JSON.stringify(testData),
    });
  }

  // Admin Dashboard APIs
  async getAllTests() {
    return this.fetchWithAuth('/api/admin/tests');
  }

  async getTestDetails(token: string) {
    return this.fetchWithAuth(`/api/admin/test/${token}/details`);
  }

  getSnapshotUrl(candidateName: string, filename: string): string {
    const jwt = localStorage.getItem('jwt');
    return `${API_BASE_URL}/api/admin/snapshot/${candidateName}/${filename}?token=${jwt}`;
  }

  // Helper method to get audio file URL
  getAudioUrl(audioPath: string): string {
    return `${API_BASE_URL}/audio/${encodeURIComponent(audioPath)}`;
  }
}

export default new ApiService();