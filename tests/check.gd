extends SceneTree

var count := 0
var steps := 0
var samples := 0
var failure := ""

func inspect(folder: String) -> bool:
    var root := "res://" + folder + "/"
    var spec: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(root + "atlas.json"))
    var original := Image.new()
    if original.load_png_from_buffer(FileAccess.get_file_as_bytes(root + "atlas.png")) != OK:
        return false
    original.convert(Image.FORMAT_RGBA8)
    var files := DirAccess.get_files_at(root)
    var loaded: Texture2D
    var textures: Array[AtlasTexture] = []
    for frame in spec.frames:
        failure = folder + " / " + str(frame.name)
        var suffix := "-" + str(frame.name).sha256_text().left(16) + ".tres"
        var filename := ""
        for file in files:
            if file.ends_with(suffix):
                if not filename.is_empty():
                    return false
                filename = file
        if filename.is_empty():
            return false
        var item := load(root + filename) as AtlasTexture
        if not item or not item.filter_clip or not item.atlas:
            return false
        if item.atlas.resource_path != root + "atlas.png" or (loaded != null and loaded != item.atlas):
            return false
        loaded = item.atlas
        textures.append(item)
        var region := Rect2(frame.x, frame.y, frame.w, frame.h)
        if item.region != region or item.get_size() != region.size:
            return false
        var sprite := Sprite2D.new()
        sprite.texture = item
        var size := sprite.get_rect().size
        sprite.free()
        if size != region.size:
            return false
        var actual := item.get_image()
        if not actual or actual.get_size() != Vector2i(region.size):
            return false
        actual.convert(Image.FORMAT_RGBA8)
        var expected := original.get_region(Rect2i(region))
        for y in range(actual.get_height()):
            for x in range(actual.get_width()):
                var a := actual.get_pixel(x, y)
                var b := expected.get_pixel(x, y)
                # Fully transparent RGB values may be filled by the image importer.
                if a.a8 != b.a8 or (b.a8 != 0 and a.to_rgba32() != b.to_rgba32()):
                    failure += " at " + str(Vector2i(x, y))
                    return false
                samples += 1
        count += 1
    if files.has("motion.tres"):
        failure = folder + " / AnimatedSprite2D"
        var truth: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(root + "expected.json"))
        var clip := load(root + "motion.tres") as SpriteFrames
        if not clip or clip.get_animation_names().size() != truth.size():
            return false
        for key in truth:
            var id := StringName(key)
            var spec_clip: Dictionary = truth[key]
            failure = folder + " / AnimatedSprite2D / " + key
            if not clip.has_animation(id) or clip.get_frame_count(id) != spec_clip.order.size():
                return false
            if clip.get_animation_speed(id) != spec_clip.fps:
                return false
            if clip.has_method("get_animation_loop_mode"):
                if int(clip.call("get_animation_loop_mode", id)) != int(spec_clip.loop):
                    return false
            elif clip.call("get_animation_loop", id) != spec_clip.loop:
                return false
            var player := AnimatedSprite2D.new()
            player.sprite_frames = clip
            player.play(id)
            var valid := player.is_playing()
            for i in range(spec_clip.order.size()):
                player.frame = i
                var frame: AtlasTexture = textures[int(spec_clip.order[i])]
                if player.frame != i or player.sprite_frames.get_frame_texture(player.animation, i) != frame:
                    valid = false
                if clip.get_frame_duration(player.animation, i) != spec_clip.holds[i]:
                    valid = false
                steps += 1
            player.free()
            if not valid:
                return false
    return true

func _init() -> void:
    var total := 0
    for folder in DirAccess.get_directories_at("res://"):
        if not folder.begins_with("assets-"):
            continue
        if not inspect(folder):
            printerr("FAIL ", failure)
            quit(1)
            return
        total += 1
    if total < 1 or count < 1:
        quit(1)
        return
    print("GODOT PASS ", total, " archives / ", count, " textures / ", samples, " pixels / ", steps, " animation steps")
    quit(0)
