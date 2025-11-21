# FILE: app.py
from flask import Flask, jsonify, request
from flask_cors import CORS
import redis
import librosa
import numpy as np
from azure.storage.blob import BlobServiceClient
import os
import logging
import json
from io import BytesIO

app = Flask(__name__)
CORS(app)

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# Redis connection
redis_client = redis.Redis(
    host=os.getenv('REDIS_HOST', 'redis-19701.c266.us-east-1-3.ec2.cloud.redislabs.com'),
    port=int(os.getenv('REDIS_PORT', 19701)),
    username='default',
    password=os.getenv('REDIS_PASSWORD', 'BqkOfUe6FNNFOlh6jn2ZCQrDJ1Y9RiAQ'),
    decode_responses=True
)

# Azure Blob Storage connection
blob_service_client = BlobServiceClient.from_connection_string(
    os.getenv('AZURE_STORAGE_CONNECTION_STRING')
)

def detect_key_and_bpm(audio_path: str) -> dict:
    """
    Detect musical key and BPM from audio file using librosa
    """
    try:
        logger.info(f"Loading audio file: {audio_path}")
        
        # Load audio file
        y, sr = librosa.load(audio_path, sr=None, mono=True)
        logger.info(f"Audio loaded: sample rate={sr}, duration={len(y)/sr:.2f}s")
        
        # Estimate BPM using librosa
        logger.info("Extracting BPM...")
        onset_env = librosa.onset.onset_strength(y=y, sr=sr)
        bpm_value = librosa.feature.tempo(onset_envelope=onset_env, sr=sr)[0]
        bpm_value = int(round(bpm_value))
        
        # Validate BPM range
        if bpm_value < 40 or bpm_value > 200:
            logger.warning(f"BPM {bpm_value} out of range")
            bpm_value = None
        else:
            logger.info(f"BPM detected: {bpm_value}")
        
        # Estimate key using chroma features
        logger.info("Extracting key...")
        chroma = librosa.feature.chroma_cqt(y=y, sr=sr)
        chroma_mean = np.mean(chroma, axis=1)
        
        # Map chroma features to notes
        notes = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
        key_index = np.argmax(chroma_mean)
        key_note = notes[key_index]
        
        # Estimate major/minor by analyzing chroma patterns
        major_profile = np.array([1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 0])
        minor_profile = np.array([1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 0, 0])
        
        major_correlation = np.correlate(chroma_mean, major_profile)[0]
        minor_correlation = np.correlate(chroma_mean, minor_profile)[0]
        
        scale = "Major" if major_correlation > minor_correlation else "Minor"
        key = f"{key_note} {scale}"
        
        logger.info(f"Key detected: {key}")
        
        return {
            "bpm": bpm_value,
            "key": key,
            "success": True
        }
        
    except Exception as e:
        logger.error(f"Error analyzing audio: {str(e)}")
        return {
            "bpm": None,
            "key": None,
            "success": False,
            "error": str(e)
        }

@app.route('/analyze', methods=['POST'])
def analyze_audio():
    """
    Analyze ALL audio files from Azure Blob Storage
    Download -> Analyze -> Store results in Redis
    """
    try:
        data = request.json or {}
        container_name = data.get('container_name', 'songs')
        
        logger.info(f"Starting batch analysis for all files in container: {container_name}")
        
        # Get all blobs from Azure
        container_client = blob_service_client.get_container_client(container_name)
        all_blobs = list(container_client.list_blobs())
        
        # Filter audio files
        audio_extensions = ('.mp3', '.wav', '.m4a', '.flac', '.ogg')
        audio_blobs = [blob for blob in all_blobs if blob.name.lower().endswith(audio_extensions)]
        
        logger.info(f"Found {len(audio_blobs)} audio files to process")
        
        if not audio_blobs:
            return jsonify({
                "success": False,
                "error": "No audio files found in container"
            }), 404
        
        results = []
        successful = 0
        failed = 0
        
        for blob in audio_blobs:
            blob_name = blob.name
            logger.info(f"Processing: {blob_name}")
            
            try:
                # Download from Azure
                blob_client = container_client.get_blob_client(blob_name)
                download_stream = blob_client.download_blob()
                audio_data = BytesIO(download_stream.readall())
                
                # Save temporarily
                temp_path = f"/tmp/{blob_name.replace('/', '_')}"
                with open(temp_path, 'wb') as f:
                    f.write(audio_data.getvalue())
                
                # Analyze
                logger.info(f"Analyzing: {blob_name}")
                analysis_result = detect_key_and_bpm(temp_path)
                
                # Store in Redis with song name as key
                redis_key = f"audio:analysis:{blob_name}"
                redis_client.set(redis_key, json.dumps(analysis_result), ex=86400)  # 24 hours
                
                logger.info(f"✓ Analysis stored in Redis: {redis_key}")
                results.append({
                    "blob_name": blob_name,
                    "analysis": analysis_result,
                    "status": "success"
                })
                successful += 1
                
                # Clean up temp file
                if os.path.exists(temp_path):
                    os.remove(temp_path)
                
            except Exception as e:
                logger.error(f"✗ Error processing {blob_name}: {str(e)}")
                results.append({
                    "blob_name": blob_name,
                    "error": str(e),
                    "status": "failed"
                })
                failed += 1
        
        logger.info(f"Batch analysis complete: {successful} successful, {failed} failed")
        
        return jsonify({
            "success": True,
            "total_files": len(audio_blobs),
            "successful": successful,
            "failed": failed,
            "results": results
        }), 200
        
    except Exception as e:
        logger.error(f"Error in /analyze endpoint: {str(e)}")
        return jsonify({
            "success": False,
            "error": str(e)
        }), 500

@app.route('/health', methods=['GET'])
def health():
    """Health check endpoint"""
    try:
        redis_client.ping()
        return jsonify({
            "status": "healthy",
            "redis": "connected"
        }), 200
    except Exception as e:
        return jsonify({
            "status": "unhealthy",
            "error": str(e)
        }), 500

@app.route('/batch-analyze', methods=['POST'])
def batch_analyze():
    """
    Alias for /analyze - processes all audio files
    """
    return analyze_audio()

if __name__ == '__main__':
    app.run(debug=True, host='0.0.0.0', port=5000)