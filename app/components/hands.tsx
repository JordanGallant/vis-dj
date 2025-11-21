'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';

export default function HandTracking() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isTouching, setIsTouching] = useState(false);
  const [rotation, setRotation] = useState(0);
  const prevYRef = useRef<number | null>(null);

  useEffect(() => {
    let hands: any = null;
    let camera: any = null;

    async function init() {
      try {
        // Get camera
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 640, height: 480 }
        });
        
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }

        // Dynamically import MediaPipe (client-side only)
        const handsModule = await import('@mediapipe/hands');
        const cameraModule = await import('@mediapipe/camera_utils');

        hands = new handsModule.Hands({
          locateFile: (file: string) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`
        });

        hands.setOptions({
          maxNumHands: 2,
          modelComplexity: 1,
          minDetectionConfidence: 0.5,
          minTrackingConfidence: 0.5
        });

        hands.onResults(onResults);

        if (videoRef.current) {
          camera = new cameraModule.Camera(videoRef.current, {
            onFrame: async () => {
              if (hands && videoRef.current) {
                await hands.send({ image: videoRef.current });
              }
            },
            width: 640,
            height: 480
          });

          camera.start();
        }
        
        setIsLoading(false);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unknown error');
        setIsLoading(false);
      }
    }

    function onResults(results: any) {
      const canvas = canvasRef.current;
      if (!canvas) return;
      
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      
      canvas.width = results.image.width;
      canvas.height = results.image.height;

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(results.image, 0, 0);

      // Check if hand is touching jogwheel area
      let touching = false;
      if (results.multiHandLandmarks) {
        for (const landmarks of results.multiHandLandmarks) {
          // Check index finger tip (landmark 8)
          const fingerTip = landmarks[8];
          const x = fingerTip.x * canvas.width;
          const y = fingerTip.y * canvas.height;
          
          // Jogwheel area (center of screen, circular region)
          const centerX = canvas.width / 2;
          const centerY = canvas.height / 2;
          const radius = 100;
          
          const distance = Math.sqrt((x - centerX) ** 2 + (y - centerY) ** 2);
          if (distance < radius) {
            touching = true;
            
            // Calculate rotation based on vertical movement
            if (prevYRef.current !== null) {
              const deltaY = y - prevYRef.current;
              // Downward movement (positive deltaY) = clockwise rotation
              // Upward movement (negative deltaY) = anticlockwise rotation
              const rotationSpeed = 5;
              setRotation(prev => prev + deltaY * rotationSpeed);
            }
            
            prevYRef.current = y;
          }
        }
      }
      
      if (!touching) {
        prevYRef.current = null;
      }
      
      setIsTouching(touching);
    }

    init();

    return () => {
      if (videoRef.current?.srcObject) {
        const tracks = (videoRef.current.srcObject as MediaStream).getTracks();
        tracks.forEach(track => track.stop());
      }
      if (hands) hands.close();
    };
  }, []);

  return (
    <div style={{ position: 'relative', width: '640px', margin: '0 auto' }}>
      {isLoading && <div style={{ padding: '20px' }}>Loading camera and MediaPipe...</div>}
      {error && <div style={{ padding: '20px', color: 'red' }}>Error: {error}</div>}
      
      <video ref={videoRef} style={{ display: 'none' }} />
      
      <div style={{ position: 'relative' }}>
        <canvas ref={canvasRef} style={{ width: '100%', maxWidth: '640px', display: 'block' }} />
        
        <div style={{
          position: 'absolute',
          top: '50%',
          left: '50%',
          transform: `translate(-50%, -50%) rotate(${rotation}deg)`,
          filter: isTouching ? 'brightness(1.5) drop-shadow(0 0 20px yellow)' : 'none',
          transition: 'filter 0.1s'
        }}>
          <Image
            src="/jogwheel.png"
            alt="Jogwheel"
            width={200}
            height={200}
            priority
          />
        </div>
      </div>
    </div>
  );
}