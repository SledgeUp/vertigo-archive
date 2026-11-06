"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  QuadraticBezierCurve3,
  Raycaster,
  RingGeometry,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { formatCoord } from "../geo";
import { LAND_MASK_BASE64, LAND_MASK_HEIGHT, LAND_MASK_WIDTH } from "./land-mask";

export type GlobeTone = "accent" | "yes" | "no" | "void" | "muted" | "silver";

export interface GlobeMarker {
  id: string;
  lat: number;
  lng: number;
  label: string;
  /** Second line under the label, e.g. funds or price. */
  detail?: string;
  kind?: "public" | "squad" | "event";
  /** 0..1, sets the pin height. */
  weight?: number;
  tone?: GlobeTone;
  /** Keep this marker's label visible even when labels="focus". */
  pinned?: boolean;
}

export interface GlobeArc {
  from: string;
  to: string;
}

export interface GlobeProps {
  markers: GlobeMarker[];
  arcs?: GlobeArc[];
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  /** Show labels for every marker, not only hovered and selected ones. */
  labels?: "all" | "focus";
  /** Wheel zoom inside the canvas. Off where the globe sits in a scrolling page. */
  zoom?: boolean;
  className?: string;
  /** Rendered when WebGL is unavailable. */
  fallback?: ReactNode;
  ariaLabel?: string;
  /** Camera distance in globe radii (default 4.3). Smaller frames the selection more tightly. */
  distance?: number;
  /** Camera distance while a marker is selected (default: 62% of distance). */
  focusDistance?: number;
}

const TONES: Record<GlobeTone, string> = {
  accent: "#d6e2f3",
  yes: "#8fc4b7",
  no: "#d39a8c",
  void: "#cdbb8e",
  muted: "#6c727c",
  silver: "#c9ced6",
};

const RADIUS = 1;
const DEG = Math.PI / 180;

function toVector(lat: number, lng: number, radius = RADIUS) {
  const phi = (90 - lat) * DEG;
  const theta = (lng + 180) * DEG;
  return new Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
}

let maskCache: Uint8Array | null = null;
function landMask() {
  if (!maskCache) {
    const raw = atob(LAND_MASK_BASE64);
    maskCache = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) maskCache[i] = raw.charCodeAt(i);
  }
  return maskCache;
}

function isLand(lat: number, lng: number) {
  const x = Math.min(LAND_MASK_WIDTH - 1, Math.floor(((lng + 180) / 360) * LAND_MASK_WIDTH));
  const y = Math.min(LAND_MASK_HEIGHT - 1, Math.floor(((90 - lat) / 180) * LAND_MASK_HEIGHT));
  const i = y * LAND_MASK_WIDTH + x;
  return ((landMask()[i >> 3] ?? 0) >> (i & 7)) & 1;
}

/** Fibonacci-sphere dots: dense silver on land, a sparse faint field over the oceans. */
function buildDots(count: number) {
  const land: number[] = [];
  const sea: number[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const lat = Math.asin(y) / DEG;
    let lng = ((golden * i) % (Math.PI * 2)) / DEG;
    if (lng > 180) lng -= 360;
    if (isLand(lat, lng)) {
      const v = toVector(lat, lng, RADIUS * 1.001);
      land.push(v.x, v.y, v.z);
    } else if (i % 7 === 0) {
      const v = toVector(lat, lng, RADIUS * 1.001);
      sea.push(v.x, v.y, v.z);
    }
  }
  return { land, sea };
}

const dotVertex = /* glsl */ `
  uniform float uSize;
  varying float vFacing;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vec3 n = normalize(normalMatrix * position);
    vFacing = dot(n, normalize(-mv.xyz));
    gl_PointSize = uSize / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const dotFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vFacing;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    if (dot(c, c) > 0.25) discard;
    float edge = smoothstep(0.0, 0.55, vFacing);
    gl_FragColor = vec4(uColor, uOpacity * edge);
  }
`;

const shellVertex = /* glsl */ `
  varying float vFacing;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vFacing = dot(normalize(normalMatrix * normal), normalize(-mv.xyz));
    gl_Position = projectionMatrix * mv;
  }
`;

const shellFragment = /* glsl */ `
  varying float vFacing;
  void main() {
    float rim = pow(1.0 - clamp(vFacing, 0.0, 1.0), 4.0);
    vec3 base = vec3(0.035, 0.04, 0.05);
    vec3 steel = vec3(0.32, 0.4, 0.52);
    gl_FragColor = vec4(mix(base, steel, rim * 0.55), 1.0);
  }
`;

function buildGraticule() {
  const points: number[] = [];
  const push = (a: Vector3, b: Vector3) => points.push(a.x, a.y, a.z, b.x, b.y, b.z);
  for (let lat = -75; lat <= 75; lat += 15) {
    for (let lng = -180; lng < 180; lng += 3) push(toVector(lat, lng, 1.0015), toVector(lat, lng + 3, 1.0015));
  }
  for (let lng = -180; lng < 180; lng += 15) {
    for (let lat = -87; lat < 87; lat += 3) push(toVector(lat, lng, 1.0015), toVector(lat + 3, lng, 1.0015));
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(points, 3));
  return new LineSegments(
    geometry,
    new LineBasicMaterial({ color: "#c9ced6", transparent: true, opacity: 0.05, depthWrite: false }),
  );
}

function webglAvailable() {
  try {
    const canvas = document.createElement("canvas");
    return !!(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

interface MarkerNode {
  marker: GlobeMarker;
  group: Group;
  head: Mesh;
  tip: Vector3;
}

interface Stage {
  renderer: WebGLRenderer;
  scene: Scene;
  camera: PerspectiveCamera;
  globe: Group;
  markerLayer: Group;
  arcLayer: Group;
  nodes: Map<string, MarkerNode>;
  arcs: Array<{ line: Line; total: number; born: number }>;
}

const MIN_DISTANCE = 1.8;
const MAX_DISTANCE = 6;
const clampDistance = (d: number) => Math.max(MIN_DISTANCE, Math.min(MAX_DISTANCE, d));

const shortestTurn = (from: number, to: number) => {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return from + d;
};

/** The operator globe: silver dot land on graphite, clickable markers and parlay arcs. */
export function Globe({
  markers,
  arcs = [],
  selectedId = null,
  onSelect,
  labels = "focus",
  zoom = false,
  className,
  fallback,
  ariaLabel = "Interactive globe of markets",
  distance = 4.3,
  focusDistance,
}: GlobeProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<Stage | null>(null);
  const labelRefs = useRef(new Map<string, HTMLDivElement>());
  const view = useRef({ yaw: -1.2, pitch: 0.35, targetYaw: null as number | null, targetPitch: 0.35, distance });
  const selectRef = useRef(onSelect);
  const selectedRef = useRef(selectedId);
  const zoomRef = useRef(zoom);
  const [supported, setSupported] = useState(true);
  const [hoverId, setHoverId] = useState<string | null>(null);
  selectRef.current = onSelect;
  selectedRef.current = selectedId;
  zoomRef.current = zoom;

  // Scene lifecycle: built once per mount.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (!webglAvailable()) {
      setSupported(false);
      return;
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const small = Math.min(window.innerWidth, window.innerHeight) < 700;
    const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.5 : 2));
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.display = "block";
    renderer.domElement.setAttribute("aria-hidden", "true");
    host.prepend(renderer.domElement);

    const scene = new Scene();
    const camera = new PerspectiveCamera(32, 1, 0.1, 100);
    camera.position.set(0, 0, view.current.distance);
    const globe = new Group();
    scene.add(globe);

    const shell = new Mesh(
      new SphereGeometry(RADIUS * 0.998, 96, 64),
      new ShaderMaterial({ vertexShader: shellVertex, fragmentShader: shellFragment }),
    );
    globe.add(shell);
    globe.add(buildGraticule());

    const { land, sea } = buildDots(small ? 26000 : 48000);
    const dotLayer = (positions: number[], color: string, opacity: number, size: number) => {
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
      return new Points(
        geometry,
        new ShaderMaterial({
          vertexShader: dotVertex,
          fragmentShader: dotFragment,
          transparent: true,
          depthWrite: false,
          uniforms: {
            uColor: { value: new Color(color) },
            uOpacity: { value: opacity },
            uSize: { value: size * renderer.getPixelRatio() },
          },
        }),
      );
    };
    globe.add(dotLayer(sea, "#7d8794", 0.28, 4.2));
    globe.add(dotLayer(land, "#d4d9e0", 0.92, 6.4));

    const markerLayer = new Group();
    const arcLayer = new Group();
    globe.add(arcLayer, markerLayer);

    const stage: Stage = { renderer, scene, camera, globe, markerLayer, arcLayer, nodes: new Map(), arcs: [] };
    stageRef.current = stage;

    const resize = () => {
      const { width, height } = host.getBoundingClientRect();
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      renderer.domElement.style.width = `${width}px`;
      renderer.domElement.style.height = `${height}px`;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(host);

    // ---- interaction
    const raycaster = new Raycaster();
    const pointer = new Vector2();
    let dragging = false;
    let moved = 0;
    let lastX = 0;
    let lastY = 0;
    let velocity = 0;
    let idleSince = performance.now();

    const pick = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointer, camera);
      const heads = [...stage.nodes.values()].map((n) => n.head);
      const hit = raycaster.intersectObjects(heads, false)[0];
      if (!hit) return null;
      const node = [...stage.nodes.values()].find((n) => n.head === hit.object);
      if (!node) return null;
      const world = node.tip.clone().applyMatrix4(globe.matrixWorld);
      return world.normalize().dot(camera.position.clone().normalize()) > 0.1 ? node.marker.id : null;
    };

    const touches = new Map<number, { x: number; y: number }>();
    let pinchStart = 0;
    let pinchDistance = 0;
    const spread = () => {
      const [a, b] = [...touches.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const onDown = (e: PointerEvent) => {
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2 && zoomRef.current) {
        pinchStart = spread();
        pinchDistance = view.current.distance;
      }
      dragging = true;
      moved = 0;
      lastX = e.clientX;
      lastY = e.clientY;
      view.current.targetYaw = null;
      renderer.domElement.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2 && pinchStart > 0) {
        view.current.distance = clampDistance(pinchDistance * (pinchStart / Math.max(1, spread())));
        moved += 10;
        return;
      }
      if (dragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        moved += Math.abs(dx) + Math.abs(dy);
        lastX = e.clientX;
        lastY = e.clientY;
        velocity = dx * 0.0055;
        view.current.yaw += velocity;
        view.current.pitch = Math.max(-0.95, Math.min(0.95, view.current.pitch + dy * 0.004));
        view.current.targetPitch = view.current.pitch;
        idleSince = performance.now();
      } else {
        const id = pick(e.clientX, e.clientY);
        renderer.domElement.style.cursor = id ? "pointer" : "grab";
        setHoverId((prev) => (prev === id ? prev : id));
      }
    };
    const onUp = (e: PointerEvent) => {
      touches.delete(e.pointerId);
      if (touches.size < 2) pinchStart = 0;
      dragging = false;
      renderer.domElement.releasePointerCapture(e.pointerId);
      idleSince = performance.now();
      if (moved < 5) selectRef.current?.(pick(e.clientX, e.clientY));
    };
    const onLeave = () => setHoverId(null);
    const onWheel = (e: WheelEvent) => {
      if (!zoomRef.current) return;
      e.preventDefault();
      // Trackpad pinch arrives as ctrl+wheel with small deltas; scale it up so it feels the same.
      const step = e.ctrlKey ? e.deltaY * 0.012 : e.deltaY * 0.0016;
      view.current.distance = clampDistance(view.current.distance + step);
    };
    const canvas = renderer.domElement;
    canvas.style.cursor = "grab";
    canvas.style.touchAction = "none";
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("wheel", onWheel, { passive: false });

    // ---- loop (paused while offscreen or hidden)
    let frame = 0;
    let visible = true;
    const io = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting;
      if (visible && !frame) frame = requestAnimationFrame(tick);
    });
    io.observe(host);
    const scratch = new Vector3();
    const camDir = new Vector3();

    function tick(now: number) {
      frame = 0;
      if (!visible || document.hidden) return;
      const v = view.current;
      if (v.targetYaw !== null) {
        v.yaw += (v.targetYaw - v.yaw) * 0.075;
        v.pitch += (v.targetPitch - v.pitch) * 0.075;
        if (Math.abs(v.targetYaw - v.yaw) < 0.0005) v.targetYaw = null;
      } else if (!dragging) {
        velocity *= 0.94;
        v.yaw += velocity;
        if (!reduced && !selectedRef.current && now - idleSince > 3500) v.yaw += 0.0007;
      }
      globe.rotation.set(v.pitch, v.yaw, 0, "XYZ");
      const fit = camera.aspect < 1 ? Math.pow(1 / camera.aspect, 0.85) : 1;
      camera.position.set(0, 0, camera.position.z + (v.distance * fit - camera.position.z) * 0.12);
      camera.lookAt(0, 0, 0);
      globe.updateMatrixWorld();
      camDir.copy(camera.position).normalize();

      for (const arc of stage.arcs) {
        const p = Math.min(1, (now - arc.born) / (reduced ? 1 : 900));
        arc.line.geometry.setDrawRange(0, Math.ceil(arc.total * p));
      }

      const rect = canvas.getBoundingClientRect();
      for (const [id, node] of stage.nodes) {
        const el = labelRefs.current.get(id);
        if (!el) continue;
        scratch.copy(node.tip).applyMatrix4(globe.matrixWorld);
        const facing = scratch.clone().normalize().dot(camDir);
        scratch.project(camera);
        const x = (scratch.x * 0.5 + 0.5) * rect.width;
        const y = (-scratch.y * 0.5 + 0.5) * rect.height;
        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
        el.style.opacity = facing > 0.18 ? "1" : facing > 0.05 ? String((facing - 0.05) / 0.13) : "0";
        el.style.visibility = facing > 0.05 ? "visible" : "hidden";
      }

      renderer.render(scene, camera);
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    const onVisibility = () => {
      if (!document.hidden && !frame) frame = requestAnimationFrame(tick);
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelAnimationFrame(frame);
      io.disconnect();
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("wheel", onWheel);
      scene.traverse((object) => {
        const disposable = object as Mesh;
        disposable.geometry?.dispose();
        const material = disposable.material;
        if (Array.isArray(material)) material.forEach((m) => m.dispose());
        else material?.dispose();
      });
      renderer.dispose();
      canvas.remove();
      stageRef.current = null;
    };
  }, []);

  // Markers: rebuilt when the marker set changes.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.markerLayer.children.slice().forEach((child) => {
      child.traverse((o) => {
        (o as Mesh).geometry?.dispose();
        ((o as Mesh).material as MeshBasicMaterial | undefined)?.dispose?.();
      });
      stage.markerLayer.remove(child);
    });
    stage.nodes.clear();
    for (const marker of markers) {
      const color = new Color(TONES[marker.tone ?? (marker.kind === "event" ? "silver" : "accent")]);
      const base = toVector(marker.lat, marker.lng, RADIUS);
      const height = marker.kind === "event" ? 0.035 : 0.06 + 0.16 * Math.max(0, Math.min(1, marker.weight ?? 0.4));
      const tip = toVector(marker.lat, marker.lng, RADIUS + height);
      const group = new Group();
      const stem = new BufferGeometry().setFromPoints([base, tip]);
      group.add(new Line(stem, new LineBasicMaterial({ color, transparent: true, opacity: 0.75 })));
      const size = marker.kind === "event" ? 0.011 : 0.022;
      const head = new Mesh(
        new PlaneGeometry(size, size),
        new MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false }),
      );
      head.position.copy(tip);
      head.lookAt(tip.clone().multiplyScalar(2));
      group.add(head);
      // Footprint ring on the surface.
      const ring = new Mesh(
        new RingGeometry(size * 0.9, size * 1.05, 32),
        new MeshBasicMaterial({ color, transparent: true, opacity: 0.55, depthWrite: false, blending: AdditiveBlending }),
      );
      ring.position.copy(toVector(marker.lat, marker.lng, RADIUS * 1.002));
      ring.lookAt(ring.position.clone().multiplyScalar(2));
      group.add(ring);
      // Generous invisible hit target around the head.
      const hit = new Mesh(
        new SphereGeometry(marker.kind === "event" ? 0.03 : 0.045, 8, 8),
        new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
      );
      hit.position.copy(tip);
      group.add(hit);
      stage.markerLayer.add(group);
      stage.nodes.set(marker.id, { marker, group, head: hit, tip });
    }
  }, [markers]);

  // Arcs between parlay legs.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    stage.arcs.forEach(({ line }) => {
      line.geometry.dispose();
      (line.material as LineBasicMaterial).dispose();
      stage.arcLayer.remove(line);
    });
    stage.arcs = [];
    for (const arc of arcs) {
      const a = stage.nodes.get(arc.from)?.tip;
      const b = stage.nodes.get(arc.to)?.tip;
      if (!a || !b) continue;
      const lift = 1 + Math.min(0.5, a.distanceTo(b) * 0.35);
      const mid = a.clone().add(b).normalize().multiplyScalar(lift);
      const points = new QuadraticBezierCurve3(a, mid, b).getPoints(64);
      const line = new Line(
        new BufferGeometry().setFromPoints(points),
        new LineBasicMaterial({ color: TONES.accent, transparent: true, opacity: 0.85 }),
      );
      stage.arcLayer.add(line);
      stage.arcs.push({ line, total: points.length, born: performance.now() });
    }
  }, [arcs, markers]);

  // Turn the selected marker to face the operator and move in on it.
  useEffect(() => {
    const node = selectedId ? stageRef.current?.nodes.get(selectedId) : null;
    view.current.distance = node ? (focusDistance ?? distance * 0.62) : distance;
    if (!node) return;
    const p = toVector(node.marker.lat, node.marker.lng);
    const v = view.current;
    v.targetYaw = shortestTurn(v.yaw, -Math.atan2(p.x, p.z));
    v.targetPitch = Math.max(-0.95, Math.min(0.95, Math.atan2(p.y, Math.hypot(p.x, p.z))));
  }, [selectedId, markers, distance, focusDistance]);

  if (!supported) {
    return (
      <div className={`v-globe v-globe--fallback ${className ?? ""}`} role="img" aria-label={ariaLabel}>
        {fallback}
      </div>
    );
  }

  return (
    <div ref={hostRef} className={`v-globe ${className ?? ""}`} role="application" aria-label={ariaLabel}>
      {zoom && (
        <div className="v-globe__zoom" role="group" aria-label="Zoom">
          <button type="button" aria-label="Zoom in" onClick={() => (view.current.distance = clampDistance(view.current.distance * 0.8))}>
            +
          </button>
          <button type="button" aria-label="Zoom out" onClick={() => (view.current.distance = clampDistance(view.current.distance * 1.25))}>
            −
          </button>
          <button
            type="button"
            aria-label="Reset view"
            className="v-globe__reset"
            onClick={() => {
              view.current.distance = selectedId ? (focusDistance ?? distance * 0.62) : distance;
            }}
          >
            ⟲
          </button>
        </div>
      )}
      <div className="v-globe__labels">
        {markers.map((marker) => {
          const focus = marker.id === selectedId || marker.id === hoverId;
          const show = labels === "all" || marker.pinned || focus;
          return (
            <div
              key={marker.id}
              ref={(el) => {
                if (el) labelRefs.current.set(marker.id, el);
                else labelRefs.current.delete(marker.id);
              }}
              className={`v-globe__label${focus ? " is-focus" : ""}${marker.id === selectedId ? " is-selected" : ""}${show ? "" : " is-hidden"}${onSelect && show ? " is-clickable" : ""}`}
              role={onSelect && show ? "button" : undefined}
              tabIndex={onSelect && show ? 0 : undefined}
              aria-label={onSelect && show ? `Select ${marker.label}` : undefined}
              onClick={show ? () => onSelect?.(marker.id) : undefined}
              onKeyDown={(e) => {
                if (show && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  onSelect?.(marker.id);
                }
              }}
              onPointerEnter={() => setHoverId(marker.id)}
              onPointerLeave={() => setHoverId((prev) => (prev === marker.id ? null : prev))}
            >
              {marker.id === selectedId && <span className="v-globe__reticle" aria-hidden="true" />}
              <span className="v-globe__name">{marker.label}</span>
              {marker.detail && <span className="v-globe__detail">{marker.detail}</span>}
              {focus && marker.kind !== "event" && <span className="v-globe__coord">{formatCoord(marker)}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default Globe;
