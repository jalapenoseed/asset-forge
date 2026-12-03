"""Shared lighting recipe and deterministic bounded environment finishing."""
import bpy, math, json, random
from pathlib import Path
from mathutils import Vector

def apply_lighting(recipe, directory):
    scene=bpy.context.scene
    for obj in list(scene.objects):
        if obj.type=='LIGHT':bpy.data.objects.remove(obj,do_unlink=True)
    world=bpy.data.worlds.new('Asset Forge '+recipe['lighting']);world.use_nodes=True;scene.world=world
    nodes=world.node_tree.nodes;bg=nodes.get('Background');bg.inputs['Strength'].default_value=recipe['skyStrength']
    color=recipe['background'].lstrip('#');bg.inputs['Color'].default_value=tuple(int(color[i:i+2],16)/255 for i in (0,2,4))+(1,)
    if recipe['lighting'] in ('daylight','golden'):
        sky=nodes.new('ShaderNodeTexSky');sky.sky_type='NISHITA';sky.sun_disc=False
        sky.sun_elevation=math.radians(recipe['sunElevation']);sky.sun_rotation=math.radians(recipe['sunAzimuth'])
        world.node_tree.links.new(sky.outputs['Color'],bg.inputs['Color'])
    light=bpy.data.lights.new('Environment sun','SUN');light.energy=recipe['sunEnergy'];light.angle=math.radians(15 if recipe['lighting']=='overcast' else 1)
    c=recipe['color'].lstrip('#');light.color=tuple(int(c[i:i+2],16)/255 for i in (0,2,4))
    obj=bpy.data.objects.new('Environment sun',light);scene.collection.objects.link(obj)
    az=math.radians(recipe['sunAzimuth']);el=math.radians(recipe['sunElevation'])
    direction=Vector((math.cos(el)*math.cos(az),math.cos(el)*math.sin(az),math.sin(el)))
    obj.rotation_euler=(-direction).to_track_quat('-Z','Y').to_euler()
    scene.view_settings.view_transform='AgX';scene.view_settings.exposure=recipe['exposure']
    scene['asset_forge_environment']=json.dumps(recipe)
    Path(directory,'environment-recipe.json').write_text(json.dumps(recipe,indent=2))

def distance_segment(x,y,a,b):
    dx=b[0]-a[0];dy=b[1]-a[1];den=dx*dx+dy*dy
    t=max(0,min(1,((x-a[0])*dx+(y-a[1])*dy)/den)) if den else 0
    return math.hypot(x-a[0]-t*dx,y-a[1]-t*dy)

def allowed(d,height,in_ring,x,y,max_slope,margin=1):
    if abs(x)>d['width']/2-margin or abs(y)>d['depth']/2-margin:return False
    if any(in_ring(x,y,b['p']) for b in d.get('buildings',[])+d.get('waters',[])):return False
    slope=math.degrees(math.atan(math.hypot((height(x+1,y)-height(x-1,y))/2,(height(x,y+1)-height(x,y-1))/2)))
    if slope>max_slope:return False
    for road in d.get('roads',[]):
        if road.get('tunnel') or road.get('bridge'):continue
        if any(distance_segment(x,y,a,b)<road['width']/2+margin for a,b in road['segments']):return False
    return True

def add_ground_detail(details,in_ring):
    d=details.d;r=details.r.get('environment');report={'grass_clumps':0,'rocks':0,'attempts':0,'fallback':'Original procedural grass/rocks; not scanned assets'}
    if not r or not d.get('options',{}).get('vegetation',True) or r['density']==0:return report
    rng=random.Random(r['seed']+17)
    target=min(20000,round({'mobile':2400,'balanced':7000,'high':10000}[r['profile']]*r['density']))
    # Original fallback detail fills gaps even when no licensed model pack is available.
    limit=target*20;rocky=any(l['kind']=='bare_rock' for l in d.get('landcover',[]))
    grass=details.color('Original grass blades',(.16,.23,.055),.95)
    rock=details.materials.get('stone') or details.color('Original stone',(.24,.22,.18),.9)
    layers=[l for l in d.get('landcover',[]) if l['kind'] in ('wood','forest','scrub','grass','grassland','meadow','bare_rock')]
    for _ in range(limit):
        if report['grass_clumps']+report['rocks']>=target:break
        report['attempts']+=1;x=rng.uniform(-d['width']/2,d['width']/2);y=rng.uniform(-d['depth']/2,d['depth']/2)
        if not any(in_ring(x,y,l['p']) for l in layers):continue
        if not allowed(d,details.height,in_ring,x,y,r['maxSlope'],1.5):continue
        z=details.height(x,y)
        if rocky or rng.random()<.035:
            radius=rng.uniform(.2,.85);vs=[(x,y,z-.08)]
            for h,scale in [(0,1),(.65,.75)]:
                for i in range(7):
                    a=i*math.tau/7;rr=radius*scale*rng.uniform(.8,1.2);vs.append((x+math.cos(a)*rr,y+math.sin(a)*rr,z+h*radius))
            vs.append((x+.1*radius,y,z+radius));fs=[]
            for i in range(7):
                j=(i+1)%7;fs.extend([(0,1+j,1+i),(1+i,1+j,8+j,8+i),(8+i,8+j,15)])
            details.emit('Original scattered rocks',vs,fs,rock);report['rocks']+=1
        else:
            vs=[];fs=[]
            for i in range(6):
                a=rng.random()*math.tau;h=rng.uniform(.15,.55);dx=math.cos(a)*.03;dy=math.sin(a)*.03;offset=len(vs)
                vs.extend([(x-dx,y-dy,z),(x+dx,y+dy,z),(x+rng.uniform(-.12,.12),y+rng.uniform(-.12,.12),z+h)])
                fs.append((offset,offset+1,offset+2))
            details.emit('Original grass clumps',vs,fs,grass);report['grass_clumps']+=1
    report['budget']=target;return report
