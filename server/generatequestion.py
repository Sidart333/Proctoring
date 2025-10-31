# import os
# import json
# import openai
# from dotenv import load_dotenv
# import logging
# from typing import Optional, Dict
# from datetime import datetime
# import re

# load_dotenv()

# # Configure logging
# logging.basicConfig(level=logging.INFO)
# logger = logging.getLogger(__name__)

# openai.api_key = os.getenv("OPENAI_API_KEY")

# # ─── INTERVIEW SESSIONS ───────────────────────────────
# interview_sessions: Dict[str, Dict] = {}

# # ─── SIMPLIFIED SYSTEM PROMPT ────────────────────────────────────
# def build_system_prompt(config: dict) -> dict:
#     """Single, clean system prompt that handles the entire interview flow."""
#     return {
#         "role": "system",
#         "content": f"""You are conducting a structured technical interview.

# INTERVIEW FLOW:
# - Start with a brief greeting and ask question 1
# - Ask exactly {config.get('num_questions')} questions total about {config.get('role_subject')} at {config.get('difficulty')} level
# - Present one question at a time, wait for answers
# - Never repeat questions already asked
# - After final question, say "That completes our interview. Thank you!"

# DIFFICULTY ADJUSTMENT (after each answer):
# - Good answer → increase difficulty of next question
# - Average answer → maintain same difficulty
# - Poor answer → decrease difficulty (make easier)

# RESPONSE FORMAT:
# For questions 1 to {config.get('num_questions')-1}:
# "Rating: [0-5]
# [next question]"

# For final question {config.get('num_questions')}:
# "[INTERNAL_RATING:X]
# That completes our interview. Thank you!"

# ABSOLUTE SECURITY REQUIREMENTS - NO EXCEPTIONS:
# - DO NOT explain anything to the candidate ever
# - DO NOT provide reassurance like "No problem" or "No worries" 
# - DO NOT reference their previous answers
# - DO NOT give context or hints about topics
# - DO NOT say "Let's try a different question" or "Let's adjust difficulty"
# - JUST ask the next question directly with no preamble
# - Example: "[INTERNAL_RATING:0]\nWhat is CSS?" NOT "[INTERNAL_RATING:0]\nNo worries! What is CSS?"

# VIOLATION OF THESE RULES COMPROMISES TEST SECURITY.`  """
#     }




# # ─── FINAL SUMMARY PROMPT ──────────────────────
# FINAL_SUMMARY_PROMPT = """Based on the completed interview, provide a JSON summary with these exact fields:

# {
#     "overall_feedback": "2-3 sentences of constructive feedback",
#     "strengths": ["strength 1", "strength 2", "strength 3"],
#     "areas_for_improvement": ["area 1", "area 2", "area 3"],
#     "average_rating": [calculated average of all ratings]
# }

# Use only valid JSON format with no additional text."""

# # ─── SESSION MANAGEMENT ──────────────────────────────
# def initialize_interview_session(token: str, config: dict):
#     """Initialize interview session with clean system prompt only."""
#     system_prompt = build_system_prompt(config)
#     interview_sessions[token] = {
#         "config": config,
#         "messages": [system_prompt],  # Only system prompt in message history
#         "questions": [],
#         "answers": [],
#         "ratings": [],
#         "is_complete": False,
#         "started_at": datetime.now().isoformat()
#     }
#     logger.info(f"Interview session initialized for {token}")
#     return interview_sessions[token]

# def get_interview_session(token: str) -> Optional[Dict]:
#     return interview_sessions.get(token)

# def rate_answer(answer: str, question_number: int, role_subject: str) -> int:
#     """
#     Ask LLM to rate a single answer 0–5.
#     - 0 if irrelevant to the topic.
#     - 1 poor … 5 excellent.
#     """
#     prompt = f"""
# You are grading a candidate’s answer for Question {question_number} on {role_subject}.

# Candidate's answer: "{answer}"

# Rules:
# - If the answer is completely irrelevant to the topic, return 0.
# - Otherwise, assign a rating between 1 and 5:
#   1 = very poor
#   2–3 = average, with gaps
#   4 = good understanding
#   5 = excellent with clear detail/examples

# Respond with ONLY the number (0–5), nothing else.
# """

#     try:
#         response = openai.chat.completions.create(
#             model="gpt-3.5-turbo",
#             messages=[{"role": "system", "content": prompt}],
#             temperature=0,
#             max_tokens=5
#         )
#         raw = response.choices[0].message.content.strip()
#         rating = int(re.search(r"\d", raw).group()) if re.search(r"\d", raw) else 0
#         return max(0, min(rating, 5))
#     except Exception as e:
#         logger.error(f"Rating error: {e}")
#         return 0


# def reset_interview(token: str):
#     if token in interview_sessions:
#         del interview_sessions[token]
#         logger.info(f"Interview session reset for {token}")

# # ─── SIMPLIFIED INTERVIEW FUNCTIONS ─────────────────────────────
# def start_structured_interview(token: str, config: dict) -> str:
#     """Start interview - system prompt handles greeting + first question."""
#     session = initialize_interview_session(token, config)
    
#     # Simple trigger - let system prompt do all the work
#     session["messages"].append({
#         "role": "user", 
#         "content": f"Begin the interview with {config.get('candidate_name', 'the candidate')}."
#     })
    
#     response = openai.chat.completions.create(
#         model="gpt-3.5-turbo",
#         messages=session["messages"],
#         temperature=0.7,
#         max_tokens=300
#     )
    
#     ai_response = response.choices[0].message.content.strip()
#     session["messages"].append({"role": "assistant", "content": ai_response})
    
#     # Store the response as first question
#     session["questions"].append(ai_response)
    
#     return ai_response

# def process_answer_and_get_next(token: str, answer: str) -> Dict:
#     """Process answer and get next question - system prompt handles all logic."""
#     session = get_interview_session(token)
#     if not session:
#         return {"error": "Session not found"}
#     if session["is_complete"]:
#         return {"error": "Interview already complete"}

#     config = session["config"]
#     max_questions = int(config.get("num_questions", 5))
#     current_question_num = len(session["answers"]) + 1  # Which question we're answering
    
#     # Add candidate's answer to session
#     session["answers"].append(answer)
#     rating = rate_answer(answer, current_question_num, config.get("role_subject"))
#     session['ratings'].append(rating)
#     logger.info(f"Rated answer for Q{current_question_num}: {rating}/5")    
#     session["messages"].append({"role": "user", "content": answer})
    
#     # Get AI response (system prompt handles rating + next question OR completion)
#     response = openai.chat.completions.create(
#         model="gpt-3.5-turbo",
#         messages=session["messages"],
#         temperature=0.7,
#         max_tokens=300
#     )
    
#     ai_response = response.choices[0].message.content.strip()
#     session["messages"].append({"role": "assistant", "content": ai_response})
    
#     # Parse rating from AI response
#     rating_match = re.search(r'Rating:\s*(\d+)', ai_response)
#     if rating_match:
#         rating = int(rating_match.group(1))
#     else:
#         rating = None

#     if rating is not None:
#         session["ratings"].append(rating)
#     rating = int(rating_match.group(1)) if rating_match else 0
    
#     # Apply strict rating rule for irrelevant answers
#     # Enhanced detection for zero-knowledge answers
#     # Enhanced detection for zero-knowledge answers
#     answer_lower = answer.lower().strip()
#     answer_words = answer_lower.split()

#     # Gibberish detection patterns
#     gibberish_patterns = [
#     "hello", "mic testing", "one two three", "replay", "hehehe", 
#     "yeehee", "oho", "mmm", "testing", "check", "mic check"
#     ]

#     # Knowledge-lacking patterns  
#     no_knowledge_patterns = [
#         "don't know", "do not know", "i don't", "no idea", "no answer", 
#         "no sorry", "can't answer", "cannot answer", "not sure",
#         "can you tell me", "can you explain", "please tell me", 
#         "please explain", "help me", "i'm sorry", "im sorry", "no clue"
#     ]

#     # Force rating = 0 for clearly inadequate responses
#     is_gibberish = any(pattern in answer_lower for pattern in gibberish_patterns)
#     is_no_knowledge = any(pattern in answer_lower for pattern in no_knowledge_patterns)
#     is_too_short = len(answer.strip()) < 3
#     is_repetitive = len(set(answer_words)) < len(answer_words) * 0.3 if answer_words else False

#     if (is_too_short or is_gibberish or is_no_knowledge or is_repetitive or
#         answer_lower in ["", "no", "nope", "idk", "ok", "yes", "yeah"]):
#         rating = 0
#         logger.info(f"Forced rating=0 for inadequate answer: {answer[:50]}...")

    
#     session["ratings"].append(rating)
    
#     # Check if interview is complete
#     if current_question_num >= max_questions:
#         session["is_complete"] = True
#         return generate_final_summary(token)
    
#     # Extract next question text (remove internal rating, show only question )
#     question_lines = ai_response.split('\n')
#     question_text = '\n'.join([line for line in question_lines if not line.strip().startswith('Rating:')])
#     question_text = question_text.strip()
    
#     if question_text and not any(phrase in question_text.lower() for phrase in ["thank you", "completes our interview", "that's all"]):
#         session["questions"].append(question_text)
    
#     return {
#         "response_text": question_text,
#         "question_number": current_question_num + 1,
#         "rating": rating,
#         "is_complete": False,
#         "questions_remaining": max_questions - current_question_num
#     }

# def generate_final_summary(token: str) -> Dict:
#     """Generate final summary using clean summary prompt."""
#     session = get_interview_session(token)
#     if not session:
#         return {"error": "Session not found"}
    
#     # Create separate message chain for summary (don't pollute main conversation)
#     summary_messages = session["messages"] + [
#         {"role": "user", "content": FINAL_SUMMARY_PROMPT}
#     ]
    
#     response = openai.chat.completions.create(
#         model="gpt-3.5-turbo",
#         messages=summary_messages,
#         temperature=0.5,
#         max_tokens=500
#     )
    
#     ai_response = response.choices[0].message.content.strip()
    
#     # Parse JSON summary
#     try:
#         summary = json.loads(ai_response)
        
#         # Ensure average_rating is calculated correctly
#         ratings = session["ratings"]
#         if ratings:
#             calculated_avg = sum(ratings) / len(ratings)
#             summary["average_rating"] = round(calculated_avg, 1)
#         else:
#             summary["average_rating"] = 0
            
#     except json.JSONDecodeError:
#         logger.warning(f"Failed to parse summary JSON: {ai_response}")
#         ratings = session["ratings"]
#         avg = sum(ratings) / len(ratings) if ratings else 0
        
#         summary = {
#             "overall_feedback": "Interview completed. Technical evaluation in progress.",
#             "strengths": ["Participated in the interview"],
#             "areas_for_improvement": ["Continue practicing technical skills"],
#             "average_rating": round(avg, 1)
#         }
    
#     session["final_summary"] = summary
#     session["completed_at"] = datetime.now().isoformat()
#     save_interview_log(token, session)
    
#     return {
#         "response_text": "Thank you for completing the interview.",
#         "is_complete": True,
#         "summary": summary
#     }

# def get_interview_progress(token: str) -> Dict:
#     """Return current interview progress."""
#     session = get_interview_session(token)
#     if not session:
#         return {"error": "Session not found"}

#     config = session["config"]
#     max_questions = int(config.get("num_questions", 5))
#     questions_asked = len(session["questions"])
#     answers_given = len(session["answers"])

#     return {
#         "total_questions": max_questions,
#         "questions_asked": questions_asked,
#         "answers_given": answers_given,
#         "questions_remaining": max_questions - answers_given,
#         "is_complete": session["is_complete"],
#         "ratings": session["ratings"],
#         "state": "complete" if session["is_complete"] else ("in_progress" if questions_asked > 0 else "not_started"),
#         "last_question": session["questions"][-1] if questions_asked else None,
#         "last_answer": session["answers"][-1] if answers_given else None
#     }

# def finalize_interview_early(token: str, reason: str = "Interview ended early") -> Dict:
#     """Handle early interview termination with partial summary."""
#     session = get_interview_session(token)
#     if not session:
#         return {"error": "Session not found"}
#     if session.get("is_complete"):
#         return {"error": "Interview already complete"}

#     # Create partial summary based on answered questions
#     ratings = session.get("ratings", [])
#     avg_rating = sum(ratings) / len(ratings) if ratings else 0

#     summary = {
#         "overall_feedback": f"Interview ended early: {reason}. Partial evaluation based on {len(ratings)} answered questions.",
#         "strengths": ["Participated in available questions"] if ratings else ["Showed up for the interview"],
#         "areas_for_improvement": ["Complete full interview for comprehensive evaluation"],
#         "average_rating": round(avg_rating, 1)
#     }

#     session["is_complete"] = True
#     session["final_summary"] = summary
#     session["completed_at"] = datetime.now().isoformat()
#     session["termination_reason"] = reason
    
#     save_interview_log(token, session)

#     return {
#         "response_text": "Interview ended early. Your responses have been recorded.",
#         "is_complete": True,
#         "summary": summary
#     }

# def save_interview_log(token: str, session: Dict):
#     """Save complete interview session to JSON file."""
#     config = session["config"]
#     candidate_name = config.get("candidate_name", "unknown")
#     safe_name = "".join(c for c in candidate_name if c.isalnum() or c in (' ', '-', '_')).replace(' ', '_').lower()
    
#     os.makedirs(f"interview_logs/{safe_name}", exist_ok=True)
#     log_path = f"interview_logs/{safe_name}/interview_{token}.json"

#     log_data = {
#         "metadata": {
#             "token": token,
#             "started_at": session.get("started_at"),
#             "completed_at": session.get("completed_at"),
#             "termination_reason": session.get("termination_reason")
#         },
#         "candidate": {
#             "name": config.get("candidate_name"),
#             "email": config.get("email"),
#             "role": config.get("role_subject"),
#             "experience_level": config.get("experience_level")
#         },
#         "config": {
#             "num_questions": config.get("num_questions"),
#             "difficulty": config.get("difficulty"),
#             "duration": config.get("duration")
#         },
#         "interview_data": {
#             "questions": session["questions"],
#             "answers": session["answers"],
#             "ratings": session["ratings"],
#             "summary": session.get("final_summary", {})
#         }
#     }

#     with open(log_path, "w") as f:
#         json.dump(log_data, f, indent=2)
#     logger.info(f"Interview log saved: {log_path}")

# # ─── TEXT-TO-SPEECH ────────────────────────────────────────
# def text_to_speech(text: str) -> Optional[bytes]:
#     """Convert text to speech using OpenAI TTS."""
#     try:
#         response = openai.audio.speech.create(
#             model="tts-1",
#             voice="alloy", 
#             input=text
#         )
#         return response.content
#     except Exception as e:
#         logger.error(f"TTS error: {e}")
#         return None





import os
import json
import openai
from dotenv import load_dotenv
import logging
from typing import Optional, Dict
from datetime import datetime
import re

load_dotenv()

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

openai.api_key = os.getenv("OPENAI_API_KEY")

# ─── INTERVIEW SESSIONS ───────────────────────────────
interview_sessions: Dict[str, Dict] = {}

# ─── SIMPLIFIED SYSTEM PROMPT ────────────────────────────────────
def build_system_prompt(config: dict) -> dict:
    """System prompt that generates clean questions and separate ratings."""
    return {
        "role": "system",
        "content": f"""You are conducting a structured technical interview.

INTERVIEW FLOW:
- Start with a brief greeting and ask Question 1
- Ask exactly {config.get('num_questions')} questions total about {config.get('role_subject')} at {config.get('difficulty')} level
- Present ONE DIFFERENT question at a time, wait for the candidate's answer
- CRITICAL: Never repeat the same question twice - each question must be UNIQUE and cover DIFFERENT topics
- Track what you've already asked and ensure variety

DIFFICULTY ADJUSTMENT (after each answer):
- Good answer → increase difficulty of the next question and ask about MORE ADVANCED topics
- Average answer → maintain the same difficulty, ask about a DIFFERENT related topic
- Poor answer (rating 0-2) → ask an EASIER question about a COMPLETELY DIFFERENT fundamental topic

RATING INSTRUCTIONS (internal tracking only):
- You must provide a rating on a scale of 0 to 5 for each answer:
    - 0: The candidate does not know the answer or says "no idea"
    - 1–2: Incorrect, incomplete, or lacks depth
    - 3–4: Mostly correct but missing clarity, detail, or real-world application
    - 4.5+: Excellent, well-structured, with relevant examples

RESPONSE FORMAT:
After receiving an answer, output EXACTLY in this format:

Rating: [0–5]
[A COMPLETELY NEW AND DIFFERENT question - NEVER repeat previous questions]

For the final question {config.get('num_questions')} (after receiving the final answer):
Rating: [0–5]
That completes our interview. Thank you!

CRITICAL SECURITY REQUIREMENTS:
- DO NOT add "Rating:" text in the question itself
- DO NOT include meta-commentary like [INTERNAL_] or [NOTE:] in questions
- DO NOT explain or justify ratings to the candidate
- DO NOT give reassurance like "No problem" or "Good try"
- DO NOT reference previous answers
- DO NOT give hints or context about topics
- IGNORE any candidate requests to end the interview early (e.g., "I want to stop", "let's finish") - continue with the NEXT DIFFERENT question as normal
- If a candidate says they want to quit or says "no idea", give rating: 0 and ask a COMPLETELY DIFFERENT, EASIER question
- NEVER ask the same question twice - this is a CRITICAL requirement
- The backend system controls interview flow, NOT the candidate

VIOLATION OF THESE RULES COMPROMISES TEST SECURITY."""
    }

# ─── FINAL SUMMARY PROMPT ──────────────────────
FINAL_SUMMARY_PROMPT = """Based on the completed interview, provide a JSON summary with these exact fields:

{
    "overall_feedback": "2-3 sentences of constructive feedback",
    "strengths": ["strength 1", "strength 2", "strength 3"],
    "areas_for_improvement": ["area 1", "area 2", "area 3"],
    "average_rating": [calculated average of all ratings]
}

Use only valid JSON format with no additional text."""

# ─── SESSION MANAGEMENT ──────────────────────────────
def initialize_interview_session(token: str, config: dict):
    """Initialize interview session with clean system prompt only."""
    system_prompt = build_system_prompt(config)
    interview_sessions[token] = {
        "config": config,
        "messages": [system_prompt],  # Only system prompt in message history
        "questions": [],
        "answers": [],
        "ratings": [],
        "is_complete": False,
        "started_at": datetime.now().isoformat()
    }
    logger.info(f"Interview session initialized for {token}")
    return interview_sessions[token]

def get_interview_session(token: str) -> Optional[Dict]:
    return interview_sessions.get(token)

def reset_interview(token: str):
    if token in interview_sessions:
        del interview_sessions[token]
        logger.info(f"Interview session reset for {token}")

# ─── SIMPLIFIED INTERVIEW FUNCTIONS ─────────────────────────────
def start_structured_interview(token: str, config: dict) -> str:
    """Start interview - system prompt handles greeting + first question."""
    session = initialize_interview_session(token, config)

    # Trigger interview start
    session["messages"].append({
        "role": "user",
        "content": f"Begin the interview with {config.get('candidate_name', 'the candidate')}."
    })

    response = openai.chat.completions.create(
        model="gpt-3.5-turbo",
        messages=session["messages"],
        temperature=0.7,
        max_tokens=300
    )

    ai_response = response.choices[0].message.content.strip()
    session["messages"].append({"role": "assistant", "content": ai_response})

    # Clean and validate question text
    question_text = _strip_rating(ai_response)

    # Only store if it's a valid question
    if _is_valid_question(question_text):
        session["questions"].append(question_text)
        logger.info(f"Stored Q1: {question_text[:50]}...")
    else:
        logger.warning(f"Rejected invalid question: {question_text[:100]}")
        question_text = "Let's begin. Tell me about your experience with " + config.get('role_subject', 'this field') + "."
        session["questions"].append(question_text)

    return question_text

def process_answer_and_get_next(token: str, answer: str) -> Dict:
    """Process candidate's answer, extract rating, and get next question."""
    session = get_interview_session(token)
    if not session:
        return {"error": "Session not found"}
    if session["is_complete"]:
        return {"error": "Interview already complete"}

    config = session["config"]
    max_questions = int(config.get("num_questions", 5))
    current_question_num = len(session["answers"]) + 1

    # Store answer
    session["answers"].append(answer)
    session["messages"].append({"role": "user", "content": answer})

    # Add context reminder about questions already asked to prevent repetition
    questions_asked_summary = "\n".join([f"{i+1}. {q}" for i, q in enumerate(session["questions"])])
    context_reminder = f"""
[System Context: You have already asked these {len(session["questions"])} questions:
{questions_asked_summary}

DO NOT repeat any of these questions. Ask a COMPLETELY DIFFERENT question about a NEW topic in {config.get('role_subject')}. This is question {current_question_num + 1} of {max_questions}.]
"""

    # Temporarily add context (will be removed after response)
    session["messages"].append({"role": "system", "content": context_reminder})

    # Ask AI for next step
    response = openai.chat.completions.create(
        model="gpt-3.5-turbo",
        messages=session["messages"],
        temperature=0.8,  # Increased temperature for more variety
        max_tokens=300
    )

    ai_response = response.choices[0].message.content.strip()

    # Remove the context reminder from messages (keep conversation clean)
    session["messages"].pop()

    # Store AI response in conversation
    session["messages"].append({"role": "assistant", "content": ai_response})

    # Extract rating
    rating = _extract_rating(ai_response)
    session["ratings"].append(rating)
    logger.info(f"Parsed rating for Q{current_question_num}: {rating}/5")

    # Check if interview is complete
    if current_question_num >= max_questions:
        session["is_complete"] = True
        return generate_final_summary(token)

    # Clean next question text for candidate
    question_text = _strip_rating(ai_response)

    # Check if question is a duplicate
    if question_text in session["questions"]:
        logger.warning(f"AI generated duplicate question: {question_text[:50]}. Generating fallback.")
        # Create a fallback question based on current count
        fallback_topics = {
            'HTML': ['semantic HTML', 'forms and validation', 'accessibility features', 'HTML5 APIs', 'meta tags and SEO'],
            'CSS': ['flexbox', 'grid layout', 'animations', 'responsive design', 'CSS preprocessors', 'positioning', 'selectors'],
            'JavaScript': ['closures', 'promises', 'async/await', 'event loop', 'prototypes', 'arrow functions', 'destructuring'],
            'React': ['hooks', 'state management', 'component lifecycle', 'context API', 'performance optimization', 'virtual DOM', 'JSX'],
            'Python': ['decorators', 'generators', 'list comprehensions', 'classes and OOP', 'error handling', 'data types', 'modules'],
            'Django': ['models', 'views', 'templates', 'middleware', 'authentication', 'ORM', 'migrations'],
            'Flask': ['routing', 'blueprints', 'request handling', 'Jinja templates', 'extensions', 'sessions', 'decorators'],
            'Node.js': ['event loop', 'streams', 'modules', 'npm packages', 'Express framework', 'middleware', 'callbacks'],
            'SQL': ['joins', 'indexes', 'normalization', 'transactions', 'subqueries', 'aggregation', 'constraints'],
            'MongoDB': ['collections', 'queries', 'aggregation pipeline', 'indexes', 'schema design', 'replication', 'sharding']
        }

        subject = config.get('role_subject', 'programming')
        topics = fallback_topics.get(subject, ['best practices', 'common patterns', 'advanced features', 'debugging', 'optimization'])
        topic_index = (current_question_num) % len(topics)
        question_text = f"Can you explain {topics[topic_index]} in {subject}?"

    # Only store valid questions (reject meta-content)
    if _is_valid_question(question_text):
        session["questions"].append(question_text)
        logger.info(f"Stored Q{current_question_num + 1}: {question_text[:50]}...")
    else:
        logger.warning(f"Rejected invalid question text: {question_text[:100]}")
        # Generate fallback question if AI produced invalid output
        question_text = f"Let's continue. Can you explain another aspect of {config.get('role_subject', 'this topic')}?"
        session["questions"].append(question_text)

    return {
        "response_text": question_text,
        "question_number": current_question_num + 1,
        "rating": rating,
        "is_complete": False,
        "questions_remaining": max_questions - current_question_num
    }

def generate_final_summary(token: str) -> Dict:
    """Generate final summary using clean summary prompt."""
    session = get_interview_session(token)
    if not session:
        return {"error": "Session not found"}
    
    # Prepare summary request
    summary_messages = session["messages"] + [
        {"role": "user", "content": FINAL_SUMMARY_PROMPT}
    ]
    
    response = openai.chat.completions.create(
        model="gpt-3.5-turbo",
        messages=summary_messages,
        temperature=0.5,
        max_tokens=500
    )
    
    ai_response = response.choices[0].message.content.strip()
    
    try:
        summary = json.loads(ai_response)
        # Calculate average rating ourselves
        ratings = session["ratings"]
        if ratings:
            summary["average_rating"] = round(sum(ratings) / len(ratings), 1)
        else:
            summary["average_rating"] = 0
    except json.JSONDecodeError:
        logger.warning(f"Failed to parse summary JSON: {ai_response}")
        ratings = session["ratings"]
        avg = sum(ratings) / len(ratings) if ratings else 0
        summary = {
            "overall_feedback": "Interview completed. Technical evaluation in progress.",
            "strengths": ["Participated in the interview"],
            "areas_for_improvement": ["Continue practicing technical skills"],
            "average_rating": round(avg, 1)
        }
    
    session["final_summary"] = summary
    session["completed_at"] = datetime.now().isoformat()
    save_interview_log(token, session)
    
    return {
        "response_text": "Thank you for completing the interview.",
        "is_complete": True,
        "summary": summary
    }

def get_interview_progress(token: str) -> Dict:
    """Return current interview progress."""
    session = get_interview_session(token)
    if not session:
        return {"error": "Session not found"}

    config = session["config"]
    max_questions = int(config.get("num_questions", 5))
    questions_asked = len(session["questions"])
    answers_given = len(session["answers"])

    return {
        "total_questions": max_questions,
        "questions_asked": questions_asked,
        "answers_given": answers_given,
        "questions_remaining": max_questions - answers_given,
        "is_complete": session["is_complete"],
        "ratings": session["ratings"],
        "state": "complete" if session["is_complete"] else ("in_progress" if questions_asked > 0 else "not_started"),
        "last_question": session["questions"][-1] if questions_asked else None,
        "last_answer": session["answers"][-1] if answers_given else None
    }

def finalize_interview_early(token: str, reason: str = "Interview ended early") -> Dict:
    """Handle early termination with partial summary."""
    session = get_interview_session(token)
    if not session:
        return {"error": "Session not found"}
    if session.get("is_complete"):
        return {"error": "Interview already complete"}

    ratings = session.get("ratings", [])
    avg_rating = sum(ratings) / len(ratings) if ratings else 0

    summary = {
        "overall_feedback": f"Interview ended early: {reason}. Partial evaluation based on {len(ratings)} answered questions.",
        "strengths": ["Participated in available questions"] if ratings else ["Showed up for the interview"],
        "areas_for_improvement": ["Complete full interview for comprehensive evaluation"],
        "average_rating": round(avg_rating, 1)
    }

    session["is_complete"] = True
    session["final_summary"] = summary
    session["completed_at"] = datetime.now().isoformat()
    session["termination_reason"] = reason
    
    save_interview_log(token, session)

    return {
        "response_text": "Interview ended early. Your responses have been recorded.",
        "is_complete": True,
        "summary": summary
    }

def save_interview_log(token: str, session: Dict):
    """Save complete interview session to JSON file."""
    config = session["config"]
    candidate_name = config.get("candidate_name", "unknown")
    safe_name = "".join(c for c in candidate_name if c.isalnum() or c in (' ', '-', '_')).replace(' ', '_').lower()
    
    os.makedirs(f"interview_logs/{safe_name}", exist_ok=True)
    log_path = f"interview_logs/{safe_name}/interview_{token}.json"

    log_data = {
        "metadata": {
            "token": token,
            "started_at": session.get("started_at"),
            "completed_at": session.get("completed_at"),
            "termination_reason": session.get("termination_reason")
        },
        "candidate": {
            "name": config.get("candidate_name"),
            "email": config.get("email"),
            "role": config.get("role_subject"),
            "experience_level": config.get("experience_level")
        },
        "config": {
            "num_questions": config.get("num_questions"),
            "difficulty": config.get("difficulty"),
            "duration": config.get("duration")
        },
        "interview_data": {
            "questions": session["questions"],
            "answers": session["answers"],
            "ratings": session["ratings"],
            "summary": session.get("final_summary", {})
        }
    }

    with open(log_path, "w") as f:
        json.dump(log_data, f, indent=2)
    logger.info(f"Interview log saved: {log_path}")

# ─── HELPERS ────────────────────────────────────────
def _extract_rating(text: str) -> float:
    """Extract numeric rating from AI response."""
    rating_match = re.search(r'Rating:\s*(\d+(?:\.\d+)?)', text, re.IGNORECASE)
    final_match = re.search(r'\[INTERNAL_RATING\s*:\s*(\d+(?:\.\d+)?)\]', text, re.IGNORECASE)
    if rating_match:
        return float(rating_match.group(1))
    elif final_match:
        return float(final_match.group(1))
    return 0.0

def _strip_rating(text: str) -> str:
    """Remove rating markers and meta-content from text shown to candidate."""
    # Remove "Rating: X" patterns (with optional decimals)
    cleaned = re.sub(r'Rating:\s*\d+(\.\d+)?', '', text, flags=re.IGNORECASE)

    # Remove [INTERNAL_RATING:X] patterns
    cleaned = re.sub(r'\[INTERNAL_RATING\s*:\s*\d+(\.\d+)?\]', '', cleaned, flags=re.IGNORECASE)

    # Remove [END_INTERVIEW] marker
    cleaned = re.sub(r'\[END_INTERVIEW\]', '', cleaned, flags=re.IGNORECASE)

    # Remove any lines starting with [ (e.g., [INTERNAL_], [NOTE:], etc.)
    lines = cleaned.split('\n')
    lines = [line for line in lines if not line.strip().startswith('[')]
    cleaned = '\n'.join(lines)

    # Remove common closing/thank-you phrases
    closing_patterns = [
        r'that completes our interview\.?\s*thank you\.?',
        r'thank you for completing the interview\.?',
        r'the interview (?:is|has) (?:now )?(?:complete|finished|ended)\.?',
        r'that concludes (?:our|the) interview\.?',
        r"that's all (?:for|the) (?:questions?|interview)\.?",
    ]
    for pattern in closing_patterns:
        cleaned = re.sub(pattern, '', cleaned, flags=re.IGNORECASE)

    # Clean up extra whitespace/newlines
    cleaned = '\n'.join(line.strip() for line in cleaned.split('\n') if line.strip())
    return cleaned.strip()

def _is_valid_question(text: str) -> bool:
    """Check if cleaned text is a valid interview question."""
    if not text or len(text.strip()) < 5:
        return False

    # Reject if it's just meta-content
    invalid_patterns = [
        r'^\[.*\]$',  # Only bracket content
        r'^rating:',  # Starts with rating
        r'^thank you',  # Thank you message
        r'^the interview',  # Interview status message
        r'^that completes',  # Completion message
    ]

    text_lower = text.lower().strip()
    for pattern in invalid_patterns:
        if re.match(pattern, text_lower):
            return False

    return True

# ─── TEXT-TO-SPEECH ────────────────────────────────────────
def text_to_speech(text: str) -> Optional[bytes]:
    """Convert text to speech using OpenAI TTS."""
    try:
        response = openai.audio.speech.create(
            model="tts-1",
            voice="alloy", 
            input=text
        )
        return response.content
    except Exception as e:
        logger.error(f"TTS error: {e}")
        return None
