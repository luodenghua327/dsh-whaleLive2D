// 局部贴图只上传一次，眼睛和嘴型单独按需刷新。每帧更新网格顶点。
// WebGL 不可用时仍沿用补画素材，以每层中心和四个边中点估计仿射变换，降级到 Canvas 2D。
import { makePose } from './idle-pose.mjs';

function canvas2d(w,h) {
  const canvas = document.createElement('canvas');
  canvas.width=w;
  canvas.height=h;
  return canvas;
}

export function gridFor({ id, at:[x,y], size:[w,h] }) {
  const rigid = ['Shoes','Face','Features','Accents','Hair_Back'].includes(id);
  const step = /Hand|Lock|Ribbon|Sleeve|Ahoge|Bow/.test(id) ? 17 : 29;
  const nx = rigid || id==='Legs' ? 1 : Math.ceil(w/step), ny = rigid ? 1 : Math.ceil(h/step);
  const vertices = new Float32Array(4*(nx+1)*(ny+1));
  const indices = new Uint16Array(6*nx*ny);
  let i=0,j=0;
  for(let row=0;row<=ny;row++) for(let col=0;col<=nx;col++) {
    const u=col/nx, v=row/ny;
    vertices[i++]=x+w*u;
    vertices[i++]=y+h*v;
    vertices[i++]=u;
    vertices[i++]=v;
    if(col===nx || row===ny) continue;
    const a=row*(nx+1)+col, b=a+nx+1;
    indices[j++]=a; indices[j++]=a+1; indices[j++]=b;
    indices[j++]=b; indices[j++]=a+1; indices[j++]=b+1;
  }
  return { vertices, indices };
}

const vertexSource = `#version 300 es
layout(location=0) in vec2 pos;
layout(location=1) in vec2 uv;
uniform vec4 frame;
out vec2 coord;
void main() {
  gl_Position = vec4(pos * frame.xy + frame.zw, 0., 1.);
  coord = uv;
}`;
const fragmentSource = `#version 300 es
precision mediump float;
uniform sampler2D art;
in vec2 coord;
out vec4 color;
void main() { color = texture(art, coord); }`;

function programFor(gl) {
  const program=gl.createProgram();
  for (const [type,source] of [[gl.VERTEX_SHADER,vertexSource],[gl.FRAGMENT_SHADER,fragmentSource]]) {
    const shader=gl.createShader(type);
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  return program;
}

class MeshSurface {
  constructor(gl,layers) {
    this.gl=gl;
    this.program=programFor(gl);
    gl.useProgram(this.program);
    this.frame=gl.getUniformLocation(this.program,'frame');
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    this.meshes=layers.map(layer=>{
      const {vertices,indices}=gridFor(layer);
      const vao=gl.createVertexArray();
      gl.bindVertexArray(vao);
      const buffer=gl.createBuffer(), index=gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      gl.bufferData(gl.ARRAY_BUFFER,vertices.byteLength,gl.DYNAMIC_DRAW);
      for(let i=0;i<2;i++) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i,2,gl.FLOAT,false,16,8*i);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
      const texture=gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D,texture);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      return {vao,buffer,index,vertices,indices,out:vertices.slice(),count:indices.length,texture,layer,version:-1};
    });
  }

  draw(ctx,pose,hidden) {
    const gl=this.gl, canvas=gl.canvas, w=ctx.canvas.width, h=ctx.canvas.height;
    if (canvas.width!==w || canvas.height!==h) {
      canvas.width=w;
      canvas.height=h;
    }
    const mat=ctx.getTransform();
    gl.viewport(0,0,w,h);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform4f(this.frame,2*mat.a/w,-2*mat.d/h,2*mat.e/w-1,1-2*mat.f/h);
    for (const mesh of this.meshes) {
      const {layer,vertices,out}=mesh;
      if (hidden.has(layer.id)) continue;
      gl.bindTexture(gl.TEXTURE_2D,mesh.texture);
      if (mesh.version!==layer.version) {
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,layer.image);
        gl.generateMipmap(gl.TEXTURE_2D);
        mesh.version=layer.version;
      }
      for(let i=0;i<vertices.length;i+=4) {
        const q=pose.point(layer.id,vertices[i],vertices[i+1]);
        out[i]=q[0];
        out[i+1]=q[1];
      }
      gl.bindVertexArray(mesh.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER,mesh.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER,0,out);
      gl.drawElements(gl.TRIANGLES,mesh.count,gl.UNSIGNED_SHORT,0);
    }
    if (gl.isContextLost()) return false;
    ctx.save();
    ctx.resetTransform();
    ctx.drawImage(canvas,0,0);
    ctx.restore();
    return true;
  }

  dispose() {
    const gl=this.gl;
    for(const m of this.meshes) {
      gl.deleteBuffer(m.buffer);
      gl.deleteBuffer(m.index);
      gl.deleteTexture(m.texture);
      gl.deleteVertexArray(m.vao);
    }
    gl.deleteProgram(this.program);
  }
}

// 用渲染时同一份三角形和重心坐标反查贴图，再由同一个点跟随每帧的变形。
export function meshHit({out,indices,vertices}, x, y) {
  for(let i=0;i<indices.length;i+=3) {
    const a=4*indices[i], b=4*indices[i+1], c=4*indices[i+2];
    const ux=out[b]-out[a], uy=out[b+1]-out[a+1];
    const vx=out[c]-out[a], vy=out[c+1]-out[a+1];
    const dx=x-out[a], dy=y-out[a+1], det=ux*vy-uy*vx;
    if (!det) continue;
    const u=(dx*vy-dy*vx)/det, v=(ux*dy-uy*dx)/det;
    if(u<0 || v<0 || u+v>1) continue;
    const position=points=>[0,1].map(k=>points[a+k]*(1-u-v)+points[b+k]*u+points[c+k]*v);
    return { source:position(vertices), position };
  }
  return null;
}

function drawFlat(ctx,layer,pose) {
  const {id, at:[x,y], size:[w,h]}=layer;
  // 一张贴图只能套一次仿射变换，降级时腿和鞋都用脚踝的刚性变换，避免鞋口错开。
  const sample=(u,v)=>pose.point(id,x+u*w,y+v*h,true);
  const [ax,ay]=sample(.5,0), [bx,by]=sample(.5,1);
  const [lx,ly]=sample(0,.5), [rx,ry]=sample(1,.5);
  const [cx,cy]=sample(.5,.5);
  const m=layer.affine=[(rx-lx)/w,(ry-ly)/w,(bx-ax)/h,(by-ay)/h,cx,cy];
  ctx.save();
  ctx.transform(...m);
  ctx.drawImage(layer.image,-w/2,-h/2);
  ctx.restore();
}

export class IdleRig {
  constructor(model,images) {
    this.layers=model.idleLayers.map(l=>{
      const [w,h]=l.size;
      let image=images.get(l.file);
      if(l.plane || l.crop) {
        const c=canvas2d(w,h);
        if(l.crop) c.getContext('2d').drawImage(image,-l.at[0],-l.at[1]);
        image=c;
      }
      if (!image || image.width!==w || image.height!==h) throw Error('待机图层尺寸异常 '+l.id);
      return {...l,image,version:0};
    });
    this.planes=this.layers.filter(l=>l.plane);
    this.hidden=new Set();
    this.mode='auto';
  }

  #init() {
    const c=canvas2d(1,1);
    this.surface=null;
    try {
      const gl=c.getContext('webgl2',{antialias:false,alpha:true,premultipliedAlpha:true,depth:false,stencil:false});
      if(!gl) return;
      this.surface=new MeshSurface(gl,this.layers);
      c.addEventListener('webglcontextlost',ev=>{
        ev.preventDefault();
        this.surface=null;
      });
      c.addEventListener('webglcontextrestored',()=>{
        if (this.disposed) return;
        try { this.surface=new MeshSurface(gl,this.layers); }
        catch (err) { console.warn('图形设备恢复后继续使用分层待机',err); }
      });
    } catch(e) {
      console.warn('当前设备改用 Canvas 分层待机',e);
    }
  }

  draw(ctx,t,state,motion,keys,paint) {
    for(const plane of this.planes) {
      const key=keys[plane.id];
      if(key===plane.key) continue;
      const target=plane.image.getContext('2d');
      target.clearRect(0,0,...plane.size);
      target.save();
      target.translate(-plane.at[0],-plane.at[1]);
      paint(target,plane.id);
      target.restore();
      plane.key=key;
      plane.version++;
    }
    const pose=makePose(t,state,motion);
    const hidden = this.drawnHidden = motion.hidden ? new Set([...this.hidden, ...motion.hidden]) : this.hidden;
    this.drawnMeshes=null;
    this.head=pose.head;
    if (this.mode!=='canvas') {
      if (this.surface===undefined) this.#init();
      try {
        if (this.surface?.draw(ctx,pose,hidden)) {
          this.drawnMeshes=this.surface.meshes;
          return 'mesh';
        }
      } catch (err) {
        this.surface?.dispose();
        this.surface=null;
        console.warn('无法使用局部贴图，改用分层待机',err);
      }
    }
    for(const l of this.layers) if(!hidden.has(l.id)) drawFlat(ctx,l,pose);
    return 'canvas';
  }

  pickGrip(x,y) {
    const probe=this.probe ??= canvas2d(1,1).getContext('2d',{willReadFrequently:true});
    // 按绘制顺序逆序遍历，只响应最上方实际可见的部位。遮住尾巴的长发和裙摆优先。
    for(let i=this.layers.length-1;i>=0;i--) {
      const {id,at:[left,top],size:[w,h],image,affine}=this.layers[i];
      if((this.drawnHidden ?? this.hidden).has(id)) continue;
      let source, position;
      if(this.drawnMeshes) {
        const hit=meshHit(this.drawnMeshes[i],x,y);
        if(!hit) continue;
        ({source,position}=hit);
      } else {
        if(!affine) continue;
        const [a,b,c,d,e,f]=affine;
        const det=a*d-b*c;
        if(!det) continue;
        source=[left+w/2+((x-e)*d-(y-f)*c)/det,top+h/2+((y-f)*a-(x-e)*b)/det];
      }
      const u=Math.floor(source[0]-left), v=Math.floor(source[1]-top);
      if(u<0 || v<0 || u>=w || v>=h) continue;
      probe.clearRect(0,0,1,1);
      probe.drawImage(image,u,v,1,1,0,0,1,1);
      if(probe.getImageData(0,0,1,1).data[3]<32) continue;
      if(id!=='Ahoge' && id!=='Tail') return null;
      return {id,x,y,source,position,index:i};
    }
    return null;
  }

  gripPoint(hit) {
    const layer=this.layers[hit.index];
    if(this.drawnMeshes && hit.position) return hit.position(this.drawnMeshes[hit.index].out);
    if(!this.drawnMeshes && layer.affine) {
      const [a,b,c,d,e,f]=layer.affine;
      const x=hit.source[0]-layer.at[0]-layer.size[0]/2, y=hit.source[1]-layer.at[1]-layer.size[1]/2;
      return [a*x+c*y+e,b*x+d*y+f];
    }
    return [hit.x,hit.y];
  }

  dispose() {
    this.disposed=true;
    this.surface?.dispose();
    this.surface=null;
  }
}
