"""
Live Interview Module
Handles WebRTC signaling, real-time transcription, and interview management
"""

import os
import json
import logging
from datetime import datetime
from typing import Dict, List, Optional
import openai

logger = logging.getLogger(__name__)

# Store active interview sessions
active_interviews: Dict[str, Dict] = {}

# Store transcripts
interview_transcripts: Dict[str, List[Dict]] = {}

class LiveInterviewManager:
    """Manages live interview sessions and transcription"""

    def __init__(self):
        self.openai_client = openai.OpenAI(api_key=os.getenv('OPENAI_API_KEY'))

    def create_interview_session(self, token: str, hr_socket_id: str) -> Dict:
        """Create a new live interview session"""
        session = {
            'token': token,
            'hr_socket_id': hr_socket_id,
            'candidate_socket_id': None,
            'started_at': datetime.utcnow().isoformat(),
            'status': 'waiting_for_candidate',
            'participants': {
                'hr': hr_socket_id,
                'candidate': None
            }
        }
        active_interviews[token] = session
        interview_transcripts[token] = []

        logger.info(f"Created interview session for token: {token}")
        return session

    def join_interview(self, token: str, socket_id: str, role: str) -> Optional[Dict]:
        """Join an existing interview session"""
        if token not in active_interviews:
            logger.error(f"Interview session not found: {token}")
            return None

        session = active_interviews[token]

        if role == 'candidate':
            session['candidate_socket_id'] = socket_id
            session['participants']['candidate'] = socket_id
            session['status'] = 'in_progress'
            logger.info(f"Candidate joined interview: {token}")

        return session

    def end_interview(self, token: str) -> bool:
        """End an interview session"""
        if token in active_interviews:
            active_interviews[token]['status'] = 'completed'
            active_interviews[token]['ended_at'] = datetime.utcnow().isoformat()
            logger.info(f"Interview ended: {token}")
            return True
        return False

    def get_session(self, token: str) -> Optional[Dict]:
        """Get interview session details"""
        return active_interviews.get(token)

    def transcribe_audio(self, audio_data: bytes, speaker: str) -> Optional[str]:
        """Transcribe audio using OpenAI Whisper API"""
        try:
            # Create a temporary file for the audio
            import tempfile
            with tempfile.NamedTemporaryFile(suffix='.webm', delete=False) as temp_audio:
                temp_audio.write(audio_data)
                temp_audio_path = temp_audio.name

            # Transcribe using Whisper API
            with open(temp_audio_path, 'rb') as audio_file:
                transcript = self.openai_client.audio.transcriptions.create(
                    model="whisper-1",
                    file=audio_file,
                    language="en"
                )

            # Clean up
            os.unlink(temp_audio_path)

            return transcript.text

        except Exception as e:
            logger.error(f"Transcription error: {str(e)}")
            return None

    def add_transcript(self, token: str, speaker: str, text: str) -> Dict:
        """Add a transcript entry"""
        if token not in interview_transcripts:
            interview_transcripts[token] = []

        entry = {
            'speaker': speaker,
            'text': text,
            'timestamp': datetime.utcnow().isoformat()
        }

        interview_transcripts[token].append(entry)
        logger.info(f"Added transcript for {token}: {speaker} - {text[:50]}...")

        return entry

    def get_transcripts(self, token: str) -> List[Dict]:
        """Get all transcripts for an interview"""
        return interview_transcripts.get(token, [])

    def cleanup_session(self, token: str):
        """Clean up interview session data"""
        if token in active_interviews:
            del active_interviews[token]
        # Keep transcripts for historical purposes
        logger.info(f"Cleaned up session: {token}")

# Global instance
live_interview_manager = LiveInterviewManager()
