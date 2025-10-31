from functools import wraps
from flask import Flask, request, send_from_directory, jsonify, send_file, session, abort
from flask_cors import CORS
from flask_socketio import SocketIO, emit, join_room, leave_room
from generatequestion import (
    start_structured_interview, 
    process_answer_and_get_next,
    get_interview_progress,
    get_interview_session,
    reset_interview,
    text_to_speech,
    initialize_interview_session,
    finalize_interview_early
)
import os
import logging
import uuid
import json
import tempfile
from datetime import datetime, timedelta, timezone
from flask_mail import Mail, Message
import jwt
import openai

# BASE_DIR = os.path.dirname(os.path.abspath(__file__))
# DIST_DIR = os.path.join(BASE_DIR, '..', 'client', 'dist')
# print("DIST_DIR ->", DIST_DIR)
# print("Exists?   ->", os.path.isdir(DIST_DIR))
# print("index.html exists? ->", os.path.exists(os.path.join(DIST_DIR, "index.html")))

app = Flask(__name__, static_folder=None)

ADMIN_USER = os.getenv('ADMIN_USER', 'admin')
ADMIN_PASS = os.getenv('ADMIN_PASS', 'supersecret')
JWT_SECRET = os.getenv("JWT_SECRET", 'my-jwt-secret')
JWT_ALGORITHM = "HS256"
JWT_EXP_MINUTES = 15
app.secret_key = os.getenv('SECRET_KEY', 'your-secret-key-here')
CORS(app, supports_credentials=True, origins=['http://localhost:5173'])
socketio = SocketIO(app, cors_allowed_origins="http://localhost:5173")
app.config.from_object('config')
mail = Mail(app)    

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

test_data_storage = {}
session_data = {
    'states': {},
    'violations': {},
}

# ─── HELPERS ─────────────────────────────────────


def send_test_email(recipient_email: str, token: str, candidate_name: str = "Candidate"):
    # The link your candidate should open — you’re serving the SPA from Flask,
    # so just point at /test/<token> on the same origin.
    base_url = os.getenv("PUBLIC_BASE_URL")
    link = f"{base_url}/test/{token}"

    subject = "Your Proctored Test Link"
    html = f"""
    <p>Hi {candidate_name},</p>
    <p>Your proctored test is ready. Click the link below to begin:</p>
    <p><a href="{link}">{link}</a></p>
    <p>This link is unique to you. Please use a desktop browser with camera access.</p>
    <p>Good luck!</p>
    """

    msg = Message(subject=subject, recipients=[recipient_email], html=html)
    mail.send(msg)

def save_test_config(token, config):
    """Save the test config to memory and JSON file"""
    test_data_storage[token] = config
    os.makedirs("uploads", exist_ok=True)
    path = f"uploads/test_{token}.json"
    with open(path, "w") as f:
        json.dump(config, f, indent=2)


def load_test_config(token):
    if token in test_data_storage:
        return test_data_storage[token]
    path = f"uploads/test_{token}.json"
    if os.path.exists(path):
        with open(path) as f:
            config = json.load(f)
            test_data_storage[token] = config
            return config
    return None

def get_or_create_session_state(token):
    if token not in session_data['states']:
        # ✅ FIX: Try to load state from JSON first
        config = load_test_config(token)
        if config and 'session_state' in config:
            session_data['states'][token] = config['session_state']
        else:
            session_data['states'][token] = {
                'current_stage': 1,
                'stages': {1: 'incomplete', 2: 'incomplete', 3: 'incomplete'},
                'terminated': False,
                'completed': False
            }
    return session_data['states'][token]


def save_session_state(token):
    """✅ NEW: Persist session state to JSON for durability"""
    config = load_test_config(token)
    if config:
        config['session_state'] = session_data['states'].get(token, {})
        save_test_config(token, config)


def update_test_status(token, new_status: str):
    """Update the test JSON file's status field"""
    config = load_test_config(token)
    if not config:
        return

    config["status"] = new_status
    test_data_storage[token] = config  # keep cache in sync

    path = f"uploads/test_{token}.json"
    with open(path, "w") as f:
        json.dump(config, f, indent=2)


def require_jwt(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        auth_header = request.headers.get("Authorization", "")
        if not auth_header.startswith("Bearer"):
            return jsonify({"error": "Missing or invalid token"})
        
        token = auth_header.split(" ")[1]
        try:
            decoded = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
            request.admin_user = decoded.get("username")
        except jwt.ExpiredSignatureError:
            return jsonify({"error": "Token expired"}), 401
        except jwt.InvalidTokenError:
            return jsonify({"error": "Invalid token"}), 401
        
        return fn(*args, **kwargs)
    
    return wrapper

# ─── ADMIN ───────────────────────────────────────
@app.route('/admin/create-test', methods=['POST'])
def create_test():
    data = request.json or {}
    email = data.get("email")
    candidate_name = data.get("candidate_name", "Candidate")

    token = str(uuid.uuid4())

    # try to send email
    email_sent = True
    try:
        send_test_email(email, token, candidate_name)
    except Exception as e:
        app.logger.exception(f"Failed to send email: {e}")
        email_sent = False

    config = {
        "token": token,
        "candidate_name": candidate_name,
        "email": email,
        "phone": data.get("phone"),
        "experience_level": data.get("experience_level"),
        "role_subject": data.get("role_subject"),
        "difficulty": data.get("difficulty"),
        "duration": int(data.get("duration", 60)),
        "num_questions": int(data.get("num_questions") or data.get("numQuestions") or 5),
        "created_at": datetime.now().isoformat(),
        "status": "pending"
    }

    save_test_config(token, config)
    get_or_create_session_state(token)

    return jsonify({
        "success": True,
        "token": token,
        "test_config": config,
        "email_sent": email_sent
    })


@app.route('/api/admin/login', methods=['POST'])
def admin_login():
    data = request.json
    username = data.get('username')
    password = data.get('password')

    if username != ADMIN_USER or password != ADMIN_PASS:
        return jsonify({"success": False, "message": "Invalid credentials"}), 401
    
    payload = {
        "username": username,
        "role": "admin",
        "exp": datetime.now(timezone.utc) + timedelta(minutes=JWT_EXP_MINUTES),
        "iat": datetime.now(timezone.utc),
    }

    token = jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


    return jsonify({"success": True, "token": token})

@app.route('/api/admin/logut', methods=['POST'])
def admin_logout():
    session.pop('admin_logged_in', None)
    session.pop('admin_username', None)
    return jsonify({'success': True, 'message': 'Logged out'})

@app.route('/api/admin/tests', methods=['GET'])
@require_jwt
def get_all_tests():
    """Get all tests with their current status"""
    try:
        uploads_dir = "uploads"
        tests = []

        if os.path.exists(uploads_dir):
            for filename in os.listdir(uploads_dir):
                if filename.startswith("test_") and filename.endswith(".json"):
                    filepath = os.path.join(uploads_dir, filename)
                    try:
                        with open(filepath, 'r') as f:
                            test_config = json.load(f)
                            token = test_config.get('token')

                            # Get session state
                            state = get_or_create_session_state(token)

                            # Get violations count
                            violations_count = len(session_data.get('violations', {}).get(token, []))

                            # Get interview progress if exists
                            interview_progress = get_interview_progress(token)
                            has_started = interview_progress.get('state') != 'not_started' if 'error' not in interview_progress else False

                            tests.append({
                                'token': token,
                                'candidate_name': test_config.get('candidate_name'),
                                'email': test_config.get('email'),
                                'phone': test_config.get('phone'),
                                'role_subject': test_config.get('role_subject'),
                                'difficulty': test_config.get('difficulty'),
                                'experience_level': test_config.get('experience_level'),
                                'duration': test_config.get('duration'),
                                'num_questions': test_config.get('num_questions'),
                                'created_at': test_config.get('created_at'),
                                'status': test_config.get('status', 'pending'),
                                'has_started': has_started,
                                'violations_count': violations_count,
                                'current_stage': state.get('current_stage'),
                                'terminated': state.get('terminated', False),
                                'completed': state.get('completed', False),
                            })
                    except Exception as e:
                        logger.error(f"Error reading test file {filename}: {e}")
                        continue

        # Sort by created_at (most recent first)
        tests.sort(key=lambda x: x.get('created_at', ''), reverse=True)

        return jsonify({'success': True, 'tests': tests})
    except Exception as e:
        logger.error(f"Error fetching tests: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/api/admin/test/<token>/details', methods=['GET'])
@require_jwt
def get_test_details(token):
    """Get detailed test results including answers, scores, violations, and snapshots"""
    try:
        # Get test config
        config = load_test_config(token)
        if not config:
            return jsonify({'error': 'Test not found'}), 404

        # Get session state
        state = get_or_create_session_state(token)

        # Get violations
        violations = session_data.get('violations', {}).get(token, [])
        # Also try to get from JSON file
        if 'violations' in config:
            violations = config.get('violations', [])

        # Get interview data from interview_logs
        candidate_name = config.get('candidate_name', 'unknown')
        safe_name = "".join(c for c in candidate_name if c.isalnum() or c in (' ', '-', '_')).replace(' ', '_').lower()
        interview_log_path = f"interview_logs/{safe_name}/interview_{token}.json"

        interview_data = None
        if os.path.exists(interview_log_path):
            with open(interview_log_path, 'r') as f:
                interview_data = json.load(f)

        # Get snapshots
        snapshots_dir = os.path.join('interview_logs', safe_name)
        snapshots = []
        if os.path.exists(snapshots_dir):
            for filename in os.listdir(snapshots_dir):
                if filename.endswith(('.jpg', '.png', '.jpeg')):
                    snapshot_type = 'baseline' if filename == 'baseline.jpg' else 'violation'
                    snapshots.append({
                        'filename': filename,
                        'type': snapshot_type,
                        'path': f'/api/admin/snapshot/{safe_name}/{filename}'
                    })

        # Compile response
        response = {
            'success': True,
            'config': config,
            'state': state,
            'violations': violations,
            'interview_data': interview_data,
            'snapshots': snapshots
        }

        return jsonify(response)
    except Exception as e:
        logger.error(f"Error fetching test details for {token}: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/api/admin/snapshot/<candidate_name>/<filename>')
def get_snapshot(candidate_name, filename):
    """Serve snapshot images for admin"""
    try:
        # Check JWT from query parameter or Authorization header
        token = request.args.get('token') or request.headers.get('Authorization', '').replace('Bearer ', '')
        if not token:
            return jsonify({'error': 'Unauthorized'}), 401

        try:
            jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        except (jwt.ExpiredSignatureError, jwt.InvalidTokenError):
            return jsonify({'error': 'Invalid or expired token'}), 401

        # Serve the snapshot file
        snapshots_dir = os.path.join('interview_logs', candidate_name)
        filepath = os.path.join(snapshots_dir, filename)

        if not os.path.exists(filepath):
            return jsonify({'error': 'Snapshot not found'}), 404

        return send_file(filepath, mimetype='image/jpeg')
    except Exception as e:
        logger.error(f"Error serving snapshot: {e}")
        return jsonify({'error': str(e)}), 500

# ─── INTERVIEW ROUTES (UPDATED) ─────────────────────────────

@app.route('/api/test/<token>/start-interview', methods=['POST'])
def start_interview(token):
    """Start the interview with greeting and first question"""
    config = load_test_config(token)
    if not config:
        return jsonify({'error': 'Invalid token'}), 404

    state = get_or_create_session_state(token)
    if state['terminated']:
        return jsonify({'error': 'Test terminated'}), 403

    # Start the interview and get greeting + first question
    first_response = start_structured_interview(token, config)

    # Generate audio if needed
    audio_content = text_to_speech(first_response)
    audio_url = None
    if audio_content:
        audio_filename = f"audio_{token}_q1.mp3"
        audio_path = os.path.join(tempfile.gettempdir(), audio_filename)
        with open(audio_path, 'wb') as f:
            f.write(audio_content)
        audio_url = f"/audio/{audio_filename}"

    return jsonify({
        'response_text': first_response,
        'audio_url': audio_url,
        'question_number': 1,
        'is_complete': False,
        'questions_remaining': config.get('num_questions', 5) - 1
    })

@app.route('/api/test/<token>/submit-text', methods=['POST'])
def submit_text_answer(token):
    """Submit answer and get next question or summary"""
    interview_session = get_interview_session(token)
    if not interview_session:
        return jsonify({"error": "Interview not started"}), 404

    data = request.json
    answer = data.get('text', '').strip()
    app.logger.info(f"[SUBMIT-TEXT] token={token}, answer={answer!r}")

    if not answer:
        return jsonify({'error': 'No answer provided'}), 400

    # Process the answer
    result = process_answer_and_get_next(token, answer)

    if "error" in result:
        return jsonify(result), 400

    # If interview is complete → final summary
    if result.get("is_complete"):
        summary = result.get("summary", {})

        # ✅ FIX: Update status to "completed" when interview finishes
        state = get_or_create_session_state(token)
        state['completed'] = True
        update_test_status(token, "completed")
        # ✅ FIX: Persist session state to JSON
        save_session_state(token)

        return jsonify({
            "response_text": result.get("response_text", ""),
            "is_complete": True,
            "summary": summary
        })

    # Otherwise, generate audio for next question
    audio_url = None
    if result.get("response_text"):
        audio_content = text_to_speech(result["response_text"])
        if audio_content:
            q_num = result.get("question_number", 0)
            audio_filename = f"audio_{token}_q{q_num}.mp3"
            audio_path = os.path.join(tempfile.gettempdir(), audio_filename)
            with open(audio_path, 'wb') as f:
                f.write(audio_content)
            audio_url = f"/audio/{audio_filename}"

    return jsonify({
        "response_text": result.get("response_text", ""),
        "audio_url": audio_url,
        "question_number": result.get("question_number", 0),
        "rating": result.get("rating", None),   # ← include per-question rating
        "is_complete": False,
        "questions_remaining": result.get("questions_remaining", 0)
    })

@app.route('/api/test/<token>/submit-audio', methods=['POST'])
def submit_audio_transcribe_only(token):
    if 'file' not in request.files:
        return jsonify({'error': 'No audio file provided'}), 400

    audio_file = request.files['file']

    try:
        from tempfile import NamedTemporaryFile
        import openai, os

        with NamedTemporaryFile(delete=False, suffix='.webm') as tmp:
            audio_file.save(tmp.name)
            tmp_path = tmp.name

        # Whisper transcription only
        with open(tmp_path, "rb") as f:
            tr = openai.audio.transcriptions.create(
                model="whisper-1",
                file=f,
                language="en", # optional, set if you want to force language
            )
        text = tr.text.strip() if hasattr(tr, "text") else ""

        # cleanup
        try:
            os.unlink(tmp_path)
        except Exception:
            pass

        return jsonify({ "transcription": text })

    except Exception as e:
        return jsonify({'error': f'Failed to transcribe: {e}'}), 500


@app.route('/api/test/<token>/progress', methods=['GET'])
def get_progress(token):
    """Get current interview progress"""
    progress = get_interview_progress(token)
    if "error" in progress:
        return jsonify(progress), 404
    return jsonify(progress)

@app.route('/api/test/<token>/reset', methods=['POST'])
def reset_interview_endpoint(token):
    """Reset the interview (for testing)"""
    reset_interview(token)
    return jsonify({"success": True, "message": "Interview reset"})

# ─── KEEP EXISTING ROUTES ─────────────────────────────

@app.route('/api/test/<token>/config', methods=['GET'])
def get_test_config(token):
    config = load_test_config(token)
    if not config:
        return jsonify({"error": "Test config not found"}), 404
    return jsonify(config)

@app.route('/api/test/<token>/validate/<int:stage>', methods=['GET'])
def validate_stage_access(token, stage):
    config = load_test_config(token)
    if not config:
        return jsonify({'allowed': False, 'message': 'Invalid token'}), 404

    state = get_or_create_session_state(token)

    if state['terminated']:
        return jsonify({'allowed': False, 'redirect': 'terminated'})
    if state['completed']:
        return jsonify({'allowed': False, 'redirect': 'feedback'})

    if stage < state['current_stage']:
        return jsonify({'allowed': False, 'redirect': state['current_stage']})
    elif stage > state['current_stage']:
        return jsonify({'allowed': False, 'redirect': state['current_stage']})

    return jsonify({'allowed': True, 'token_state': state, 'session_data': config})

@app.route('/api/test/<token>/update-stage', methods=['POST'])
def update_stage(token):
    data = request.json
    stage = data.get('stage')
    status = data.get('status')
    state = get_or_create_session_state(token)

    if stage in [1, 2, 3]:
        state['stages'][stage] = status

        if status == 'complete':
            if stage < 3:
                # move to next stage
                state['current_stage'] = stage + 1
                # ✅ optional: mark as in_progress if stage 1 is complete
                if stage == 1:
                    update_test_status(token, "in_progress")
            else:
                # finished stage 3 = test done
                state['completed'] = True
                update_test_status(token, "completed")

    # ✅ FIX: Persist session state to JSON
    save_session_state(token)

    return jsonify({'success': True, 'token_state': state})


##################################################################################

@app.route('/api/test/<token>/snapshot', methods=['POST'])
def upload_snapshot(token):
    try:
        if 'snapshot' not in request.files:
            return jsonify({'error': 'No snapshot provided'}), 400

        file = request.files['snapshot']
        config = load_test_config(token)
        if not config:
            return jsonify({"error": "Invalid token"}), 404

        candidate_name = config.get('candidate_name', 'unknown')
        safe_name = "".join(c for c in candidate_name if c.isalnum() or c in (' ', '-', '_')).rstrip().replace(' ', '_').lower()
        candidate_dir = os.path.join('interview_logs', safe_name)
        os.makedirs(candidate_dir, exist_ok=True)

        # 👇 Different filename based on kind
        kind = request.args.get('kind', 'cheating')
        if kind == 'baseline':
            filename = "baseline.jpg"   # always overwrite with latest
        else:
            filename = f"cheating_snapshot_{datetime.now().strftime('%Y%m%d_%H%M%S')}.png"

        filepath = os.path.join(candidate_dir, filename)
        file.save(filepath)

        return jsonify({'success': True, 'filename': filename, 'kind': kind})
    except Exception as e:
        logger.error(f"Snapshot upload failed: {e}")
        return jsonify({'error': str(e)}), 500



@app.route('/api/test/<token>/violations', methods=['POST'])
def record_violation(token):
    data = request.json
    violation = {
        'type': data.get('type'),
        'timestamp': data.get('timestamp', datetime.now().isoformat()),
        'details': data.get('details', '')
    }

    if token not in session_data['violations']:
        session_data['violations'][token] = []
    session_data['violations'][token].append(violation)

    path = f"uploads/test_{token}.json"
    if os.path.exists(path):
        try:
            with open(path, "r") as f:
                config = json.load(f)
        except json.JSONDecodeError:
            # fallback if file is corrupted
            config = {}

        if "violations" not in config:
            config["violations"] = []
        config['violations'].append(violation)

        with open(path, "w") as f:
            json.dump(config, f, indent=2)

    count = len(session_data['violations'][token])
    if count >= 3:
        state = get_or_create_session_state(token)
        state['terminated'] = True
        update_test_status(token, "terminated")
        # ✅ FIX: Persist session state to JSON
        save_session_state(token)

    return jsonify({'success': True, 'violation_count': count, 'max_reached': count >= 3})

@app.route('/api/test/<token>/finalize-early', methods=['POST'])
def finalize_early_route(token):
    """Endpoint for finishing the interview early (candidate clicks Finish)."""
    reason = (request.json or {}).get("reason", "Candidate ended test early")
    config = load_test_config(token)
    if not config:
        return jsonify({'error': 'Invalid token'}), 404

    sess = get_interview_session(token)
    if not sess:
        return jsonify({'error': 'Interview not started'}), 400

    result = finalize_interview_early(token, reason)

    state = get_or_create_session_state(token)
    state['completed'] = True
    state['termination_reason'] = reason
    update_test_status(token, "completed")
    # ✅ FIX: Persist session state to JSON
    save_session_state(token)

    return jsonify({
        "success": True,
        "answered_questions": sess.get("actual_questions_asked", 0),
        "total_questions": config.get("num_questions", 5),
        "summary": result.get("summary", {})
    })



@app.route('/api/test/<token>/finalize', methods=['POST'])
def finalize_test(token):
    reason = (request.json or {}).get("reason", "Terminated")
    config = load_test_config(token)
    if not config:
        return jsonify({'error': 'Invalid token'}), 404

    # Ensure a session exists (if candidate never started, we still log something)
    sess = get_interview_session(token)
    if not sess:
        sess = initialize_interview_session(token, config)

    result = finalize_interview_early(token, reason)

    # Also mark global state as completed
    state = get_or_create_session_state(token)
    state['completed'] = True
    state['termination_reason'] = reason
    state['terminated'] = True

    # ✅ FIX: Update status field in JSON to "terminated"
    update_test_status(token, "terminated")
    # ✅ FIX: Persist session state to JSON
    save_session_state(token)

    return jsonify({"success": True, "result": result})


@app.route('/api/test/<token>/terminate', methods=['POST'])
def terminate_test(token):
    reason = request.json.get("reason", "No reason provided")
    state = get_or_create_session_state(token)
    state["terminated"] = True
    state["termination_reason"] = reason
    state["terminated_at"] = datetime.now().isoformat()

    update_test_status(token, "terminated")

    try:
        finalize_interview_early(token, reason)
        state['completed'] = True

    except Exception as e:
        app.logger.exception(f"Auto-finalize during terminate: {e}")

    # ✅ FIX: Persist session state to JSON
    save_session_state(token)

    return jsonify({"success": True, "message": f"Test terminated: {reason}"})

@app.route('/api/test/<token>/status', methods=['GET'])
def get_test_status(token):
    config = load_test_config(token)
    if not config:
        return jsonify({'error': 'Invalid token'}), 404
    state = get_or_create_session_state(token)
    
    # Get interview progress
    interview_progress = get_interview_progress(token)

    return jsonify({
        'token': token,
        'candidate_info': config,
        'state': state,
        'violations': len(session_data.get('violations', {}).get(token, [])),
        'interview_progress': interview_progress
    })

@app.route('/audio/<filename>')
def serve_audio_file(filename):
    if '..' in filename or '/' in filename:
        abort(403)
    path = os.path.join(tempfile.gettempdir(), filename)
    if not os.path.exists(path):
        abort(404)
    return send_file(path, mimetype='audio/mpeg')

@app.route("/api/health")
def health():
    return jsonify({"ok": True})

# ---------- Static files & SPA fallback ----------
# @app.route("/", defaults={"path": ""})
# @app.route("/<path:path>")
# def serve_frontend(path):
#     # Prevent React from swallowing API routes
#     if path.startswith("api/"):
#         return "Not Found", 404

#     # If the requested path is a real file in dist (e.g., assets/..., favicon, etc.), serve it
#     candidate = os.path.join(DIST_DIR, path)
#     if path and os.path.exists(candidate) and os.path.isfile(candidate):
#         return send_from_directory(DIST_DIR, path)

#     # Otherwise, serve index.html (React Router handles /admin, /test/:id, etc.)
#     return send_from_directory(DIST_DIR, "index.html") 

if __name__ == '__main__':
    os.makedirs("uploads", exist_ok=True)
    socketio.run(app, host='0.0.0.0', port=8000, debug=True)