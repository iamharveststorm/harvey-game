import json
import math
import struct
import sys
from pathlib import Path

import numpy as np
import trimesh

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
ASSETS = ROOT / 'код' / 'симуляция' / 'мини' / 'assets'
OUT = HERE / 'модель'
D = math.pi / 180
CAD = json.loads((ASSETS / 'mini_visual.json').read_text(encoding='utf-8'))
G = CAD['G']
COX, FEM, TIB, FOOT_R = G['cox'], G['fem'], G['tib'], G['foot_r']
ZJ = TIB - FEM * math.sin(20 * D)
MATERIALS = {
    'orange': (0.90, 0.40, 0.12, 0.58, 0.0),
    'grey': (0.22, 0.25, 0.28, 0.42, 0.18),
    'servo': (0.08, 0.09, 0.10, 0.38, 0.20),
    'tpu': (0.07, 0.08, 0.08, 0.90, 0.0),
    'pcb': (0.14, 0.35, 0.24, 0.56, 0.0),
    'battery': (0.14, 0.42, 0.51, 0.38, 0.10),
    'screen': (0.43, 0.91, 0.94, 0.30, 0.0),
}


def translation(value):
    return trimesh.transformations.translation_matrix(np.asarray(value, dtype=float) * 0.001)


def rotation(axis, angle):
    return trimesh.transformations.rotation_matrix(angle, axis)


def material(name):
    r, g, b, roughness, metallic = MATERIALS[name]
    return trimesh.visual.material.PBRMaterial(
        name=f'MAT_{name}', baseColorFactor=[r, g, b, 1.0],
        roughnessFactor=roughness, metallicFactor=metallic,
        emissiveFactor=[0.2, 0.75, 0.8] if name == 'screen' else [0, 0, 0],
    )


def node(scene, name, parent, matrix):
    scene.graph.update(frame_to=name, frame_from=parent, matrix=matrix)


def add_part(scene, name, parent, matrix, cache, materials):
    for filename, finish in CAD['bodies'].get(name, []):
        if filename not in cache:
            mesh = trimesh.load_mesh(ASSETS / filename)
            if not mesh.is_watertight or not mesh.is_winding_consistent:
                raise ValueError(f'Invalid source mesh: {filename}')
            cache[filename] = mesh
        mesh = cache[filename].copy()
        mesh.visual = trimesh.visual.TextureVisuals(material=materials[finish])
        scene.add_geometry(
            mesh, node_name=f'SM_{name}_{finish}', geom_name=f'SM_{name}_{finish}',
            parent_node_name=parent, transform=matrix,
        )


def articulated_scene():
    scene = trimesh.Scene()
    world = np.eye(4)
    world[:3, :3] = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], dtype=float)
    node(scene, 'Harvey_Root', 'world', world)
    node(scene, 'torso', 'Harvey_Root', translation([0, 0, ZJ]))
    cache = {}
    materials = {name: material(name) for name in MATERIALS}
    add_part(scene, 'torso', 'torso', np.eye(4), cache, materials)
    for name, (x, y, yaw) in G['mounts'].items():
        coxa = f'joint_{name}_coxa'
        femur = f'joint_{name}_femur'
        knee = f'joint_{name}_knee'
        node(scene, coxa, 'torso', translation([x, y, 0]) @ rotation([0, 0, 1], yaw * D))
        add_part(scene, 'leg_coxa', coxa, np.eye(4), cache, materials)
        node(scene, femur, coxa, translation([COX, 0, 0]) @ rotation([0, 1, 0], -20 * D))
        add_part(scene, 'leg_femur', femur, np.eye(4), cache, materials)
        node(scene, knee, femur, translation([FEM, 0, 0]) @ rotation([0, 1, 0], 110 * D))
        add_part(scene, 'leg_tibia', knee, np.eye(4), cache, materials)
    for side in ['L', 'R']:
        sign = 1 if side == 'L' else -1
        yaw = f'joint_{side}_shoulder_yaw'
        lift = f'joint_{side}_shoulder_lift'
        elbow = f'joint_{side}_elbow'
        hand = f'frame_{side}_hand'
        jaw = f'joint_{side}_jaw'
        eye = f'joint_{side}_eye'
        node(scene, yaw, 'torso', translation(G['arm_s'][side]) @ rotation([0, 0, 1], sign * 8 * D))
        add_part(scene, f'{side}_ay', yaw, np.eye(4), cache, materials)
        node(scene, lift, yaw, rotation([0, 1, 0], -50 * D))
        add_part(scene, f'{side}_up', lift, np.eye(4), cache, materials)
        node(scene, elbow, lift, translation([G['a1'], 0, 0]) @ rotation([0, 1, 0], 130 * D))
        add_part(scene, f'{side}_fore', elbow, np.eye(4), cache, materials)
        node(scene, hand, elbow, translation([G['fore'], 0, 0]))
        add_part(scene, f'{side}_hand', hand, np.eye(4), cache, materials)
        node(scene, jaw, hand, translation([CAD['GX'], sign * CAD['GY'], 0]) @ rotation([0, 0, 1], sign * 10 * D))
        add_part(scene, f'{side}_jaw', jaw, np.eye(4), cache, materials)
        node(scene, eye, 'torso', translation(G['eye'][side]))
        add_part(scene, f'{side}_eye', eye, np.eye(4), cache, materials)
    return scene


def write_glb(scene, path):
    data = trimesh.exchange.export.export_glb(scene)
    temporary = path.with_suffix('.tmp')
    try:
        temporary.write_bytes(data)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def glb_json(path):
    data = path.read_bytes()
    if data[:4] != b'glTF':
        raise ValueError(f'Invalid GLB: {path}')
    length, kind = struct.unpack_from('<II', data, 12)
    if kind != 0x4E4F534A:
        raise ValueError(f'Missing GLB JSON: {path}')
    return json.loads(data[20:20 + length])


def main(out_dir=None):
    out = Path(out_dir) if out_dir else OUT
    out.mkdir(parents=True, exist_ok=True)
    articulated = articulated_scene()
    static = trimesh.Scene()
    for node_name in articulated.graph.nodes_geometry:
        matrix, geometry_name = articulated.graph[node_name]
        mesh = articulated.geometry[geometry_name].copy()
        mesh.apply_transform(matrix)
        static.add_geometry(mesh, node_name=node_name, geom_name=node_name)
    write_glb(static, out / 'harvey-static.glb')
    write_glb(articulated, out / 'harvey-articulated.glb')
    loaded = trimesh.load(out / 'harvey-static.glb', force='scene')
    dimensions = (np.asarray(loaded.extents) * 1000).tolist()
    joints = [node for node in glb_json(out / 'harvey-articulated.glb')['nodes'] if node.get('name', '').startswith('joint_')]
    triangles = sum(len(mesh.faces) for mesh in articulated.geometry.values())
    if len(joints) != 28 or triangles != 118992 or not 190 <= dimensions[0] <= 240:
        raise ValueError(f'Export validation failed: joints={len(joints)}, triangles={triangles}, dimensions={dimensions}')
    print(json.dumps({
        'validation': 'PASS', 'triangles': int(triangles),
        'articulated_joints': len(joints), 'dimensions_mm': dimensions,
    }))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else None)
