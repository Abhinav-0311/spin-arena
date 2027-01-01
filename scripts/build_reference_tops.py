"""Build the ten Spin Arena tops from the studio turnaround drawings.

Run with Blender --background --factory-startup --python this_file.py --
OUTPUT_DIRECTORY [--previews]. Lengths are in existing Spin Arena units.
"""

import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector


DESIGNS = [
    # ID, metal, bright, dark/polymer, inlay, cap, count, profile
    ("vanguard-pegasus", "b6cad6", "26bced", "145a9c", "83e8ff", "d8e5eb", 6, "wing"),
    ("titan-aegis", "4a6072", "eab941", "202e48", "ffe086", "aebfce", 8, "shield"),
    ("vortex-serpent", "c3cbca", "26a951", "15542f", "a0df32", "94ce39", 3, "spiral"),
    ("blaze-phoenix", "a4311d", "fa4d22", "84231c", "ffd66a", "f2c766", 7, "flame"),
    ("chrono-sphinx", "8f4fc2", "d8a84e", "221c35", "ffe095", "303040", 6, "crown"),
    ("reaper-scythe", "757e8c", "ec4899", "1a1b1e", "f071ab", "292636", 4, "scythe"),
    ("giga-mammoth", "a8a29e", "d97706", "292524", "d9a365", "774520", 6, "block"),
    ("draco-fang", "818997", "ef4444", "1e1b4b", "f97316", "252538", 5, "fang"),
    ("sonic-falcon", "e2e8f0", "06b6d4", "0891b2", "9cf5ff", "d3e3ed", 5, "feather"),
    ("apex-chimera", "94a1ad", "f97316", "1e1b4b", "ffc085", "453069", 3, "chimera"),
]

# Normalized sector angle and radius, clockwise from each blade's root.
FOILS = {
    "wing": [(0,.79),(.13,1.01),(.32,1.26),(.55,1.43),(.78,1.40),(.96,1.30),(.75,1.21),(.55,1.02),(.56,.81),(.45,.68),(.18,.68)],
    "spiral": [(0,.61),(.20,.92),(.43,1.16),(.69,1.25),(.92,1.24),(1.10,1.13),(.87,1.14),(.62,1.06),(.38,.87),(.28,.56),(.12,.51)],
    "flame": [(0,.86),(.12,1.10),(.30,1.21),(.58,1.26),(.77,1.45),(.96,1.38),(.88,1.18),(.75,1.03),(.55,.83),(.38,.71),(.12,.72)],
    "scythe": [(0,.76),(.09,1.03),(.27,1.32),(.48,1.48),(.76,1.42),(.86,1.34),(.61,1.30),(.40,1.15),(.36,1.00),(.51,.93),(.43,.73),(.19,.67)],
    "fang": [(0,.79),(.10,1.12),(.31,1.38),(.58,1.30),(.76,1.44),(.91,1.51),(.85,1.22),(.63,1.05),(.58,.84),(.42,.73),(.16,.67)],
    "feather": [(0,.70),(.13,.94),(.33,1.14),(.57,1.39),(.81,1.47),(.91,1.32),(.82,1.17),(.63,1.10),(.49,.97),(.44,.78),(.24,.60)],
    "chimera": [(0,.82),(.13,1.17),(.23,1.19),(.35,1.44),(.49,1.37),(.56,1.22),(.73,1.39),(.91,1.30),(.88,1.12),(.72,.96),(.57,.79),(.40,.72),(.16,.71)],
}

# Raised center-cap linework, in cap-local units. The main colored inlays and
# wheel silhouette also distinguish the tops when this art is too small to read.
EMBLEMS = [
    [[(-.20,.04),(-.13,.17),(-.09,.08),(-.05,.21),(0,.10),(.05,.21),(.09,.08),(.13,.17),(.20,.04),(.08,-.06),(0,-.19),(-.08,-.06),(-.20,.04)],[(0,.11),(0,-.14)]],
    [[(-.15,.10),(0,.19),(.15,.10),(.13,-.08),(0,-.20),(-.13,-.08),(-.15,.10)],[(0,-.14),(0,.13)], [(-.10,.06),(0,-.03),(.10,.06)]],
    [[(-.13,-.15),(.06,-.17),(.15,-.11),(.11,-.03),(-.08,-.04),(-.15,.03),(-.12,.13),(.02,.17),(.13,.12),(.08,.07),(-.01,.08)],[(.02,.17),(.13,.20)]],
    [[(0,-.19),(-.14,-.09),(-.16,.03),(-.10,.14),(-.04,.04),(.04,.19),(.10,.06),(.15,.09),(.15,-.04),(.08,-.15),(0,-.19)],[(0,-.16),(-.035,-.07),(.04,.01),(.07,-.08),(0,-.16)]],
    [[(-.16,-.09),(-.14,.07),(-.06,.15),(0,.21),(.06,.15),(.14,.07),(.16,-.09),(.10,-.16),(-.10,-.16),(-.16,-.09)],[(-.08,.03),(.08,.03)],[(-.06,-.07),(.06,-.07)],[(0,-.14),(0,.14)]],
    [[(-.07,-.16),(-.07,-.09),(-.14,-.05),(-.15,.06),(-.08,.15),(.08,.15),(.15,.06),(.14,-.05),(.07,-.09),(.07,-.16),(-.07,-.16)],[(-.105,.035),(-.045,.02)],[(.045,.02),(.105,.035)],[(0,-.02),(0,-.055)]],
    [[(-.15,.13),(-.10,.03),(-.055,.09),(0,.05),(.055,.09),(.10,.03),(.15,.13)], [(-.12,.02),(-.17,-.075),(-.12,-.13),(-.055,-.09),(0,-.16),(.055,-.09),(.12,-.13),(.17,-.075),(.12,.02)],[(0,.05),(0,-.09)]],
    [[(-.17,-.13),(-.07,-.03),(-.12,.05),(-.065,.13),(.025,.12),(.11,.20),(.09,.095),(.176,.055),(.075,-.015),(.135,-.09),(.01,-.085),(-.035,-.17)],[(.014,.062),(.075,.057)]],
    [[(-.18,-.09),(-.04,-.11),(.15,-.01),(.19,.14),(.07,.075),(.115,.17),(-.04,.065),(-.095,.095),(-.15,.025),(-.18,-.09)],[(-.11,-.04),(.12,.025)]],
    [[(-.17,.14),(-.08,.10),(0,.19),(.08,.10),(.17,.14),(.14,-.03),(0,-.19),(-.14,-.03),(-.17,.14)],[(-.10,.039),(0,-.015),(.10,.039)],[(0,.14),(0,-.14)]],
]


def linear(channel):
    return channel / 12.92 if channel <= .04045 else ((channel + .055) / 1.055) ** 2.4


def material(name, color, metalness, roughness):
    rgba = tuple(linear(int(color[i:i + 2], 16) / 255) for i in (0, 2, 4)) + (1.,)
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = rgba
    mat.use_nodes = True
    node = mat.node_tree.nodes.get("Principled BSDF")
    node.inputs["Base Color"].default_value = rgba
    node.inputs["Metallic"].default_value = metalness
    node.inputs["Roughness"].default_value = roughness
    return mat


def mesh(name, verts, faces, mat):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.update()
    ob = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(mat)
    return ob


def disk_points(radius, count, offset=0):
    return [(radius * math.cos(offset + math.tau * i / count),
             radius * math.sin(offset + math.tau * i / count)) for i in range(count)]


def bevel(ob, width, segments=1):
    mod = ob.modifiers.new("Machined edge", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.harden_normals = True
    normal = ob.modifiers.new("Weighted normals", "WEIGHTED_NORMAL")
    normal.keep_sharp = True


def profile(name, rings, sides, mat, offset=0, smooth=True):
    verts = [(x, y, z) for radius, z in rings for x, y in disk_points(radius, sides, offset)]
    faces = [tuple(reversed(range(sides)))]
    for ring in range(len(rings) - 1):
        a = ring * sides
        for i in range(sides):
            j = (i + 1) % sides
            faces.append((a+i, a+j, a+sides+j, a+sides+i))
    a = len(verts) - sides
    faces.append(tuple(a+i for i in range(sides)))
    ob = mesh(name, verts, faces, mat)
    for poly in list(ob.data.polygons)[1:-1]:
        poly.use_smooth = smooth
    return ob


def ring(name, outer, inner, lo, hi, mat, count=40):
    points = [(x, y, z) for r,z in [(outer,lo),(outer,hi),(inner,hi),(inner,lo)]
              for x,y in disk_points(r,count)]
    faces = []
    for k in range(4):
        a, b = k*count, ((k+1)%4)*count
        for i in range(count):
            j = (i+1)%count
            faces.append((a+i,a+j,b+j,b+i))
    return mesh(name, points, faces, mat)


def prism(name, points, base, height, mat, chamfer=.026, rise=0.):
    area = sum(p[0]*q[1] - p[1]*q[0] for p,q in zip(points, points[1:]+points[:1]))
    if area < 0:
        points = list(reversed(points))
    n = len(points)
    heights = [base + rise * (math.hypot(x,y)-.8) for x,y in points]
    verts = [(x,y,z+lift) for lift in (0,height) for (x,y),z in zip(points,heights)]
    faces = [tuple(reversed(range(n))), tuple(range(n,n+n))]
    faces.extend((i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n))
    ob = mesh(name, verts, faces, mat)
    if chamfer:
        bevel(ob, chamfer)
    return ob


def polar_outline(spec, angle, span):
    return [(r*math.cos(angle+u*span),r*math.sin(angle+u*span)) for u,r in spec]


def inset(points, fraction):
    x = sum(p[0] for p in points)/len(points)
    y = sum(p[1] for p in points)/len(points)
    return [(x+(px-x)*fraction,y+(py-y)*fraction) for px,py in points]


def soften(points, radius=.17):
    """Round the plan-view joins while preserving each foil's leading edge."""
    result = []
    for prev, cur, nxt in zip(points[-1:] + points[:-1], points, points[1:] + points[:1]):
        result.extend([
            tuple((1-radius)*a + radius*b for a,b in zip(cur,prev)),
            tuple((1-radius)*a + radius*b for a,b in zip(cur,nxt)),
        ])
    return result


def radial_plate(half_angle, inner, outer, angle):
    return polar_outline([(-1,inner),(-1,outer-.12),(-.67,outer),(.67,outer),
                          (1,outer-.12),(1,inner),(.65,inner-.07),(-.65,inner-.07)],angle,half_angle)


def lines(name, strokes, z, mat):
    verts, faces = [], []
    for stroke in strokes:
        for (x1,y1),(x2,y2) in zip(stroke,stroke[1:]):
            d = math.hypot(x2-x1,y2-y1)
            dx,dy = (x2-x1)/d,(y2-y1)/d
            w = .013
            start = len(verts)
            verts.extend([(x1-w*dx-w*dy,y1-w*dy+w*dx,z),
                          (x1-w*dx+w*dy,y1-w*dy-w*dx,z),
                          (x2+w*dx+w*dy,y2+w*dy-w*dx,z),
                          (x2+w*dx-w*dy,y2+w*dy+w*dx,z)])
            faces.append(tuple(range(start,start+4)))
    return mesh(name, verts, faces, mat)


def build_top(index, spec):
    name, steel, color, stem_color, highlight, cap_color, count, kind = spec
    metal = material("01 | Machined alloy",steel,.78,.26)
    body = material("02 | Anodized wheel",color,.54,.29)
    polymer = material("03 | Driver polymer",stem_color,.12,.34)
    inlay = material("04 | Enamel inlay",highlight,.35,.30)
    cap = material("05 | Face bolt",cap_color,.43,.32)
    seam = material("06 | Recessed seams","20252c",.32,.39)
    ink = material("07 | Emblem", "faf4ee" if kind in {"scythe","chimera","block","flame","crown"} else stem_color,.15,.34)
    dark_tip=material("08 | Driver contact","333135",.12,.46)

    tips = {
        "wing": [(.15,0),(.22,.045),(.23,.13),(.27,.20),(.27,.29)],
        "shield": [(.055,0),(.20,.045),(.27,.14),(.24,.22),(.24,.29)],
        "spiral": [(.025,0),(.16,.18),(.18,.22),(.22,.29)],
        "flame": [(.10,0),(.21,.075),(.23,.16),(.25,.26)],
        "crown": [(.07,0),(.19,.055),(.24,.14),(.24,.24)],
        "scythe": [(.037,0),(.15,.13),(.19,.22),(.22,.29)],
        "block": [(.19,0),(.33,.075),(.34,.17),(.30,.26)],
        "fang": [(.08,0),(.21,.085),(.25,.19),(.26,.28)],
        "feather": [(.030,0),(.12,.10),(.16,.23),(.20,.30)],
        "chimera": [(.070,0),(.17,.065),(.22,.15),(.24,.26)]
    }
    profile("Driver tip",tips[kind],8 if kind in {"feather","fang","chimera"} else 24,
            metal if kind in {"spiral","shield"} else polymer if kind in {"wing","flame","feather","fang","chimera"} else dark_tip)
    profile("Driver track",[(.23,.22),(.31,.26),(.34,.33),(.34,.42),(.44,.48),
            (.44,.58),(.59,.65),(.62,.78)],16,polymer,smooth=False)
    ring("Machined lower collar",.51,.36,.50,.59,polymer,24)
    for i in range(16):
        lug=radial_plate(.048,.449,.548,i*math.tau/16)
        prism("Driver collar rib",lug,.517,.061,polymer,.012)

    inner_r = 1.15 if kind in {"shield","block","crown"} else 1.00 if kind in {"wing","flame","spiral"} else .89
    core_sides = 8 if kind=="shield" else 12 if kind in {"block","crown"} else 36
    profile("Wheel base",[(inner_r-.10,.68),(inner_r,.74),(inner_r,.91),(inner_r-.07,.97)],
            core_sides,metal,smooth=core_sides>12)
    ring("Recessed wheel channel",.85,.48,.91,1.005,seam)
    ring("Clear wheel collar",.71,.47,1.00,1.09,polymer if kind in {"shield","scythe","fang","block"} else body)
    for i in range(count):
        angle = math.tau*i/count
        cut = polar_outline([(-.3,.56),(.3,.56),(.2,.687),(-.2,.687)],angle,.25)
        prism("Collar face groove",cut,1.0905,.009,seam,.0)

    if kind == "spiral":
        for i in range(4):
            angle=i*math.tau/4
            outer=polar_outline([(0,1.06),(0,1.25),(.15,1.40),(.43,1.46),(.76,1.45),(.97,1.38),(.95,1.24),(.72,1.17),(.35,1.17)],angle,math.tau/4)
            prism("Silver rim quadrant",outer,.76,.24,metal,.043)
    if kind in FOILS:
        for i in range(count):
            span=math.tau/count
            angle=i*span
            shape=polar_outline(FOILS[kind],angle,span)
            curved=kind in {"wing","spiral","flame","scythe","feather"}
            if curved:
                shape=soften(shape)
            skin=body if kind in {"flame","spiral","chimera"} else metal
            accent=inlay if kind in {"flame","spiral","fang"} else body
            if kind=="chimera":
                skin=[body,material("Violet horn","7c3aed",.51,.28),
                      material("Green fang","22c55e",.51,.28)][i]
                accent=[inlay,material("Violet inlay","b48bf6",.35,.34),
                        material("Green inlay","73df8c",.35,.34)][i]
            prism("Swept contact blade",shape,.77,.255,skin,.044,.06 if kind=="flame" else .02)
            if kind in {"scythe","fang","feather","wing"}:
                trace=polar_outline(FOILS[kind],angle+.055*span,span)
                if curved:
                    trace=soften(trace)
                prism("Swept wheel inlay",inset(trace,.63),1.025,.048,accent,.016)
                hub = polar_outline([(.05,.52),(.13,.73),(.25,.93),(.37,.86),(.37,.66),(.22,.49)],angle,span)
                prism("Counter swept spoke",hub,1.045,.075,accent if kind=="wing" else metal,.018)
            else:
                relief=inset(shape,.56 if kind in {"flame","chimera"} else .69)
                prism("Colored relief on blade",relief,1.036,.049,accent,.020)
            if kind=="chimera":
                fang=polar_outline([(-.05,.53),(-.08,.73),(0,.98),(.13,.86),(.16,.64),(.08,.52)],angle,span)
                prism("Silver divider claw",fang,1.02,.11,metal,.027)
    else:
        for i in range(count):
            angle=math.tau*i/count
            outer=1.44 if kind!="crown" else 1.39
            plate=radial_plate(math.pi/count*.92,.89,outer,angle)
            prism("Armor segment",plate,.75,.29 if kind=="block" else .25,metal,.048)
            if kind=="shield":
                badge=polar_outline([(-.38,1.05),(.38,1.05),(.23,1.28),(0,1.35),(-.23,1.28)],angle,math.pi/count)
                prism("Gold shield triangle",badge,1.005,.075,body,.025)
                prism("Inlaid shield highlight",inset(badge,.64),1.077,.014,inlay,.007)
            elif kind=="block":
                tusk=radial_plate(.17,.75,1.47,angle)
                prism("Bronze impact brace",tusk,.78,.32,body,.047)
                bolt=polar_outline([(-.40,1.06),(-.40,1.23),(.40,1.23),(.40,1.06)],angle,.18)
                prism("Brace embossed bolt",bolt,1.103,.033,inlay,.015)
            else:
                point=polar_outline([(-.48,.87),(-.28,1.08),(0,1.31),(.28,1.08),(.48,.87),(.19,.94),(0,1.09),(-.19,.94)],angle,math.pi/count)
                prism("Gold crown point",point,1.01,.082,body,.020)
                prism("Purple crown relief",radial_plate(.17,.72,.96,angle+math.pi/count),1.005,.064,metal,.021)

    cap_r=.40 if kind in {"crown","scythe","fang"} else .43
    profile("Inset medallion mount",[(.50,1.065),(.49,1.14),(.46,1.176)],6,
            body if kind in {"flame","spiral","crown","block","chimera"} else metal,math.pi/6,False)
    profile("Hexagonal face bolt",[(cap_r,1.14),(cap_r,1.235),(cap_r-.035,1.271)],
            6,cap,math.pi/6,False)
    ring("Raised face inner rim",.277,.246,1.263,1.279,
         inlay if kind in {"crown","block","chimera","flame"} else body, 6)
    lines("Original emblem relief",EMBLEMS[index],1.279,ink)
    # Batch opaque pieces with the same finish into one render primitive.
    # Evaluate bevels first to retain each part's original edge treatment.
    batches = {}
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for ob in list(bpy.context.scene.objects):
        mat = ob.data.materials[0]
        evaluated = bpy.data.meshes.new_from_object(ob.evaluated_get(depsgraph))
        part = bpy.data.objects.new(ob.name + " export", evaluated)
        bpy.context.collection.objects.link(part)
        batches.setdefault(mat, []).append(part)
        bpy.data.objects.remove(ob, do_unlink=True)
    for mat, parts in batches.items():
        bpy.ops.object.select_all(action="DESELECT")
        for part in parts:
            part.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]
        if len(parts) > 1:
            bpy.ops.object.join()
        result = bpy.context.view_layer.objects.active
        result.name = mat.name
        result["spin_arena_model"] = name


def preview(path, view):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 440
    scene.render.resolution_y = 360
    scene.render.resolution_percentage = 100
    scene.world = bpy.data.worlds.new("Neutral studio")
    scene.world.color = (.2,.2,.2)
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.exposure = -.32
    if hasattr(scene, "eevee"):
        scene.eevee.taa_render_samples = 8
    camera = bpy.data.objects.new("Preview camera",bpy.data.cameras.new("Preview camera"))
    scene.collection.objects.link(camera)
    camera.location = {"hero":(4,-5,4.4),"top":(0,0,7),"side":(0,-7,.72)}[view]
    camera.rotation_euler = (Vector((0,0,.72))-camera.location).to_track_quat("-Z","Y").to_euler()
    camera.data.type = "ORTHO"
    camera.data.ortho_scale = 3.55
    scene.camera = camera
    for loc,power,size in [((1,-3,5),650,4),((-3,1,3),480,3),((2,3,4),520,3)]:
        data=bpy.data.lights.new("Studio softbox","AREA")
        data.energy,data.shape,data.size=power,"DISK",size
        light=bpy.data.objects.new("Studio softbox",data)
        scene.collection.objects.link(light)
        light.location = loc
        light.rotation_euler=(Vector((0,0,.65))-light.location).to_track_quat("-Z","Y").to_euler()
    objects = [o for o in scene.objects if o.type in {"LIGHT","CAMERA"}]
    scene.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)
    for obj in objects:
        bpy.data.objects.remove(obj,do_unlink=True)


def main():
    args = sys.argv[sys.argv.index("--")+1:]
    out=Path(args[0]).resolve()
    out.mkdir(exist_ok=True,parents=True)
    for index, spec in enumerate(DESIGNS):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        build_top(index,spec)
        filename=spec[0]
        bpy.ops.export_scene.gltf(filepath=str(out/(filename+".glb")),export_format="GLB",
                                  export_apply=True,export_yup=True,export_extras=True)
        if "--previews" in args:
            for view in ("hero","top","side"):
                preview(out/(filename+"-"+view+".png"),view)


if __name__ == "__main__":
    main()
